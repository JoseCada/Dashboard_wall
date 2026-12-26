let activoSeleccionado = "NVDA";
let timeframeSeleccionado = "D";
let datosActualesMercado = [];

// Abre el gráfico del ticker en TradingView sin seleccionar la fila.
function abrirTradingViewTicker(symbol) {
  const ticker = String(symbol || "").trim().toUpperCase();
  if (!ticker) return;

  const url =
    "https://es.tradingview.com/chart/ZdAlHYYW/?symbol=" +
    encodeURIComponent(ticker);

  window.open(url, "_blank", "noopener,noreferrer");
}

// Indicadores por defecto: MACD + una Media Móvil Exponencial.
// Nota: el widget gratuito de TradingView no permite varias instancias del
// mismo indicador con longitudes distintas vía configuración (eso requiere
// la Charting Library de pago) - por eso usamos solo una MME configurable.
const ESTUDIOS_MME = ["MACD@tv-basicstudies", "MAExp@tv-basicstudies"];
const LONGITUD_MME_DEFECTO = 50;

// Opciones comunes de TradingView para tener SIEMPRE el gráfico completo
// (herramientas de dibujo, rangos de fecha, detalles, etc.) en las 3 pestañas.
function opcionesGraficoCompleto(symbol, interval, containerId, studies) {
  return {
    "autosize": true,
    "symbol": symbol,
    "interval": interval || "D",
    "timezone": "Etc/UTC",
    "theme": "dark",
    "style": "1",
    "locale": "es",
    "toolbar_bg": "#f1f3f6",
    "enable_publishing": false,
    "allow_symbol_change": true,
    "hide_side_toolbar": false,
    "hide_top_toolbar": false,
    "hide_legend": false,
    "withdateranges": true,
    "details": true,
    "hotlist": false,
    "calendar": false,
    "save_image": true,
    "studies": studies || [],
    "studies_overrides": {
      "moving average exponential.length": LONGITUD_MME_DEFECTO
    },
    "container_id": containerId
  };
}


// ============================================================
// REDIMENSIONAR COLUMNA DEL SCANNER
// ============================================================

function configurarRedimensionScanner(container) {
  const layout = container.querySelector('.scanner-layout');
  const columna = layout?.querySelector('.side-card');
  const grafico = layout?.querySelector('.chart-card');

  if (!layout || !columna || !grafico) return;
  if (layout.querySelector('.scanner-resizer')) return;

  const resizer = document.createElement('div');
  resizer.className = 'scanner-resizer';
  resizer.setAttribute('role', 'separator');
  resizer.setAttribute('aria-label', 'Cambiar ancho de la columna del scanner');
  resizer.setAttribute('title', 'Arrastra para ensanchar o estrechar el scanner');
  resizer.setAttribute('tabindex', '0');
  layout.insertBefore(resizer, grafico);

  let anchoGuardado = 380;
  try {
    const guardado = Number(localStorage.getItem('scanner-column-width'));
    if (Number.isFinite(guardado) && guardado >= 280) anchoGuardado = guardado;
  } catch (_) {}
  layout.style.setProperty('--scanner-col-width', `${anchoGuardado}px`);

  let arrastrando = false;

  const limitarAncho = (ancho) => {
    const maximo = Math.min(900, Math.floor(window.innerWidth * 0.65));
    return Math.max(280, Math.min(maximo, ancho));
  };

  const aplicarAncho = (ancho) => {
    const anchoFinal = limitarAncho(ancho);
    layout.style.setProperty('--scanner-col-width', `${anchoFinal}px`);
    try {
      localStorage.setItem('scanner-column-width', String(anchoFinal));
    } catch (_) {}
  };

  resizer.addEventListener('pointerdown', (event) => {
    arrastrando = true;
    resizer.setPointerCapture?.(event.pointerId);
    document.body.classList.add('scanner-resizing');
    event.preventDefault();
  });

  resizer.addEventListener('pointermove', (event) => {
    if (!arrastrando) return;
    const rect = layout.getBoundingClientRect();
    aplicarAncho(event.clientX - rect.left);
  });

  const terminarArrastre = () => {
    arrastrando = false;
    document.body.classList.remove('scanner-resizing');
  };

  resizer.addEventListener('pointerup', terminarArrastre);
  resizer.addEventListener('pointercancel', terminarArrastre);
  resizer.addEventListener('lostpointercapture', terminarArrastre);

  resizer.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const actual = parseFloat(
      getComputedStyle(layout).getPropertyValue('--scanner-col-width')
    ) || 380;
    aplicarAncho(actual + (event.key === 'ArrowRight' ? 20 : -20));
  });
}


// ============================================================
// 1. CARGA MODULAR DE LA PESTAÑA SCANNER
// ============================================================

async function cargarPestanaScanner() {
  const container = document.getElementById('tab-scanner');
  if (!container) return;

  try {
    const response = await fetch('tabs/tab1.html');
    if (!response.ok) throw new Error('No se pudo cargar tabs/tab1.html');

    const html = await response.text();
    container.innerHTML = html;

    configurarRedimensionScanner(container);

    await cargarTickersBroker();
    cargarListaMercadoReal();

  } catch (error) {
    console.error('Error cargando la pestaña:', error);

    container.innerHTML =
      '<p style="color:var(--neg-red); padding:20px;">' +
      'Error al cargar tabs/tab1.html. Revisa la ruta.' +
      '</p>';
  }
}


// ============================================================
// 2. OBTENCIÓN DE DATOS DEL SCANNER
// ============================================================

// Suma al listado los tickers de tu broker que no salgan en el top de FMP,
// usando los datos cacheados por Google Finance.
//
// IMPORTANTE:
// Ahora también transportamos:
// - num_analistas
// - precio_objetivo
//
async function sumarTickersBrokerFaltantes(quotesFmp) {

  if (tickersBrokerSet.size === 0) {
    return quotesFmp;
  }

  const yaPresentes = new Set(
    quotesFmp.map(q => String(q.symbol || '').toUpperCase())
  );

  const faltantes = [...tickersBrokerSet]
    .filter(t => !yaPresentes.has(t));

  if (faltantes.length === 0) {
    return quotesFmp;
  }

  try {

    const preciosGoogle = await DB.getGoogleFinancePrices();

    const mapaPrecios = {};

    preciosGoogle.forEach(p => {
      if (!p?.ticker) return;

      mapaPrecios[
        String(p.ticker).toUpperCase()
      ] = p;
    });

    const extras = faltantes
      .filter(t => mapaPrecios[t])
      .map(t => {

        const info = mapaPrecios[t];

        return {
          symbol: t,
          name: '',

          regularMarketPrice:
            Number(info.precio) || 0,

          regularMarketChangePercent:
            Number(info.cambio_pct) || 0,

          num_analistas:
            Number(info.num_analistas) || 0,

          precio_objetivo:
            Number(info.precio_objetivo) || 0
        };
      });

    return [
      ...quotesFmp,
      ...extras
    ];

  } catch (error) {

    console.error(
      'Error obteniendo datos Google Finance para tickers del broker:',
      error
    );

    return quotesFmp;
  }
}


let activoSeleccionado = "NVDA";
let timeframeSeleccionado = "D";
let datosActualesMercado = [];

// Abre el gráfico del ticker en TradingView sin seleccionar la fila.
function abrirTradingViewTicker(symbol) {
  const ticker = String(symbol || "").trim().toUpperCase();
  if (!ticker) return;

  const url =
    "https://es.tradingview.com/chart/ZdAlHYYW/?symbol=" +
    encodeURIComponent(ticker);

  window.open(url, "_blank", "noopener,noreferrer");
}

// Indicadores por defecto: MACD + una Media Móvil Exponencial.
// Nota: el widget gratuito de TradingView no permite varias instancias del
// mismo indicador con longitudes distintas vía configuración (eso requiere
// la Charting Library de pago) - por eso usamos solo una MME configurable.
const ESTUDIOS_MME = ["MACD@tv-basicstudies", "MAExp@tv-basicstudies"];
const LONGITUD_MME_DEFECTO = 50;

// Opciones comunes de TradingView para tener SIEMPRE el gráfico completo
// (herramientas de dibujo, rangos de fecha, detalles, etc.) en las 3 pestañas.
function opcionesGraficoCompleto(symbol, interval, containerId, studies) {
  return {
    "autosize": true,
    "symbol": symbol,
    "interval": interval || "D",
    "timezone": "Etc/UTC",
    "theme": "dark",
    "style": "1",
    "locale": "es",
    "toolbar_bg": "#f1f3f6",
    "enable_publishing": false,
    "allow_symbol_change": true,
    "hide_side_toolbar": false,
    "hide_top_toolbar": false,
    "hide_legend": false,
    "withdateranges": true,
    "details": true,
    "hotlist": false,
    "calendar": false,
    "save_image": true,
    "studies": studies || [],
    "studies_overrides": {
      "moving average exponential.length": LONGITUD_MME_DEFECTO
    },
    "container_id": containerId
  };
}


// ============================================================
// REDIMENSIONAR COLUMNA DEL SCANNER
// ============================================================

function configurarRedimensionScanner(container) {
  const layout = container.querySelector('.scanner-layout');
  const columna = layout?.querySelector('.side-card');
  const grafico = layout?.querySelector('.chart-card');

  if (!layout || !columna || !grafico) return;
  if (layout.querySelector('.scanner-resizer')) return;

  const resizer = document.createElement('div');
  resizer.className = 'scanner-resizer';
  resizer.setAttribute('role', 'separator');
  resizer.setAttribute('aria-label', 'Cambiar ancho de la columna del scanner');
  resizer.setAttribute('title', 'Arrastra para ensanchar o estrechar el scanner');
  resizer.setAttribute('tabindex', '0');
  layout.insertBefore(resizer, grafico);

  let anchoGuardado = 380;
  try {
    const guardado = Number(localStorage.getItem('scanner-column-width'));
    if (Number.isFinite(guardado) && guardado >= 280) anchoGuardado = guardado;
  } catch (_) {}
  layout.style.setProperty('--scanner-col-width', `${anchoGuardado}px`);

  let arrastrando = false;

  const limitarAncho = (ancho) => {
    const maximo = Math.min(900, Math.floor(window.innerWidth * 0.65));
    return Math.max(280, Math.min(maximo, ancho));
  };

  const aplicarAncho = (ancho) => {
    const anchoFinal = limitarAncho(ancho);
    layout.style.setProperty('--scanner-col-width', `${anchoFinal}px`);
    try {
      localStorage.setItem('scanner-column-width', String(anchoFinal));
    } catch (_) {}
  };

  resizer.addEventListener('pointerdown', (event) => {
    arrastrando = true;
    resizer.setPointerCapture?.(event.pointerId);
    document.body.classList.add('scanner-resizing');
    event.preventDefault();
  });

  resizer.addEventListener('pointermove', (event) => {
    if (!arrastrando) return;
    const rect = layout.getBoundingClientRect();
    aplicarAncho(event.clientX - rect.left);
  });

  const terminarArrastre = () => {
    arrastrando = false;
    document.body.classList.remove('scanner-resizing');
  };

  resizer.addEventListener('pointerup', terminarArrastre);
  resizer.addEventListener('pointercancel', terminarArrastre);
  resizer.addEventListener('lostpointercapture', terminarArrastre);

  resizer.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const actual = parseFloat(
      getComputedStyle(layout).getPropertyValue('--scanner-col-width')
    ) || 380;
    aplicarAncho(actual + (event.key === 'ArrowRight' ? 20 : -20));
  });
}


// ============================================================
// 1. CARGA MODULAR DE LA PESTAÑA SCANNER
// ============================================================

async function cargarPestanaScanner() {
  const container = document.getElementById('tab-scanner');
  if (!container) return;

  try {
    const response = await fetch('tabs/tab1.html');
    if (!response.ok) throw new Error('No se pudo cargar tabs/tab1.html');

    const html = await response.text();
    container.innerHTML = html;

    configurarRedimensionScanner(container);

    await cargarTickersBroker();
    cargarListaMercadoReal();

  } catch (error) {
    console.error('Error cargando la pestaña:', error);

    container.innerHTML =
      '<p style="color:var(--neg-red); padding:20px;">' +
      'Error al cargar tabs/tab1.html. Revisa la ruta.' +
      '</p>';
  }
}


// ============================================================
// 2. OBTENCIÓN DE DATOS DEL SCANNER
// ============================================================

// Suma al listado los tickers de tu broker que no salgan en el top de FMP,
// usando los datos cacheados por Google Finance.
//
// IMPORTANTE:
// Ahora también transportamos:
// - num_analistas
// - precio_objetivo
//
async function sumarTickersBrokerFaltantes(quotesFmp) {

  if (tickersBrokerSet.size === 0) {
    return quotesFmp;
  }

  const yaPresentes = new Set(
    quotesFmp.map(q => String(q.symbol || '').toUpperCase())
  );

  const faltantes = [...tickersBrokerSet]
    .filter(t => !yaPresentes.has(t));

  if (faltantes.length === 0) {
    return quotesFmp;
  }

  try {

    const preciosGoogle = await DB.getGoogleFinancePrices();

    const mapaPrecios = {};

    preciosGoogle.forEach(p => {
      if (!p?.ticker) return;

      mapaPrecios[
        String(p.ticker).toUpperCase()
      ] = p;
    });

    const extras = faltantes
      .filter(t => mapaPrecios[t])
      .map(t => {

        const info = mapaPrecios[t];

        return {
          symbol: t,
          name: '',

          regularMarketPrice:
            Number(info.precio) || 0,

          regularMarketChangePercent:
            Number(info.cambio_pct) || 0,

          num_analistas:
            Number(info.num_analistas) || 0,

          precio_objetivo:
            Number(info.precio_objetivo) || 0
        };
      });

    return [
      ...quotesFmp,
      ...extras
    ];

  } catch (error) {

    console.error(
      'Error obteniendo datos Google Finance para tickers del broker:',
      error
    );

    return quotesFmp;
  }
}


async function cargarListaMercadoReal() {

  const selElement =
    document.getElementById('sel-screener');

  const tbody =
    document.getElementById('tbl-activos-body');

  if (!selElement || !tbody) return;

  const tipoScreener =
    selElement.value;

  tbody.innerHTML =
    '<tr>' +
    '<td colspan="5" style="text-align:center; color:#787b86;">' +
    'Cargando mercado...' +
    '</td>' +
    '</tr>';

  try {

    // Pedimos hasta 1000 candidatos para que el listado alcance porcentajes
    // menos extremos y pueda aproximarse mejor al listado del broker.
    // El servidor aplica el mínimo de capitalización de 300 millones.
    const url =
      `${SUPABASE_URL}/functions/v1/market-screener?type=${tipoScreener}&count=1000&min_market_cap=100000000`;

    const res = await fetch(url, {
      headers: {
        'Authorization':
          `Bearer ${await obtenerTokenSesion()}`
      }
    });

    if (!res.ok) {

      const detalle =
        await res.json().catch(() => ({}));

      throw new Error(
        detalle.error ||
        `Error ${res.status}`
      );
    }

    const respuesta =
      await res.json();

    let quotes =
      Array.isArray(respuesta) ? respuesta : [];

    // No añadir aquí tickers del broker: esta tabla debe mostrar
    // exclusivamente los mayores ganadores o perdedores del día.
    // Normalizamos el porcentaje por si la API lo devuelve como texto.
    const obtenerCambioPct = (item) => {
      const valor =
        item?.regularMarketChangePercent ??
        item?.changesPercentage ??
        item?.changePercentage ??
        0;

      const numero = typeof valor === 'string'
        ? parseFloat(valor.replace('%', '').replace(',', '.'))
        : Number(valor);

      return Number.isFinite(numero) ? numero : 0;
    };

    if (tipoScreener === 'day_gainers') {
      quotes = quotes
        .filter(item => obtenerCambioPct(item) > 0)
        .sort((a, b) => obtenerCambioPct(b) - obtenerCambioPct(a));
    } else if (tipoScreener === 'day_losers') {
      quotes = quotes
        .filter(item => obtenerCambioPct(item) < 0)
        .sort((a, b) => obtenerCambioPct(a) - obtenerCambioPct(b));
    }

    // Límite visible: hasta 250 resultados.
    quotes = quotes.slice(0, 250);

    datosActualesMercado = quotes;

    renderizarFilasActivos(
      datosActualesMercado
    );

  } catch (error) {

    console.error(
      "Error al obtener mercado en tiempo real:",
      error
    );

    tbody.innerHTML =
      `<tr>
        <td colspan="5"
            style="text-align:center; color:var(--neg-red);">
          ${error.message ||
          'Error al conectar con el servidor'}
        </td>
      </tr>`;
  }
}


// ============================================================
// FORMATEADORES ANTIGUOS
// ============================================================
//
// Se mantienen por compatibilidad con cualquier otra parte del
// proyecto que pudiera utilizarlos.
//

function formatearDivergencia(macd, rsi) {

  if (!macd && !rsi) {
    return '<span style="color:#787b86;">—</span>';
  }

  const partes = [];

  if (macd === 'ALCISTA') {
    partes.push(
      '<span class="text-pos" title="Divergencia alcista en MACD">' +
      '🔼MACD</span>'
    );
  }

  if (macd === 'BAJISTA') {
    partes.push(
      '<span class="text-neg" title="Divergencia bajista en MACD">' +
      '🔽MACD</span>'
    );
  }

  if (rsi === 'ALCISTA') {
    partes.push(
      '<span class="text-pos" title="Divergencia alcista en RSI">' +
      '🔼RSI</span>'
    );
  }

  if (rsi === 'BAJISTA') {
    partes.push(
      '<span class="text-neg" title="Divergencia bajista en RSI">' +
      '🔽RSI</span>'
    );
  }

  return partes.join(' ');
}


function formatearVolumen(v) {

  if (!v) return '—';

  if (v >= 1_000_000) {
    return (v / 1_000_000).toFixed(1) + 'M';
  }

  if (v >= 1_000) {
    return (v / 1_000).toFixed(0) + 'K';
  }

  return String(v);
}


// ============================================================
// ORDENACIÓN DEL SCANNER
// ============================================================

let ordenScanner = {
  columna: null,
  direccion: 'desc'
};


function ordenarScanner(columna) {

  const columnasValidas = [
    'cambio',
    'analistas',
    'objetivo'
  ];

  if (!columnasValidas.includes(columna)) {
    return;
  }

  if (ordenScanner.columna === columna) {

    ordenScanner.direccion =
      ordenScanner.direccion === 'desc'
        ? 'asc'
        : 'desc';

  } else {

    ordenScanner.columna = columna;
    ordenScanner.direccion = 'desc';
  }

  const mapaCampos = {

    cambio:
      'regularMarketChangePercent',

    analistas:
      'num_analistas',

    objetivo:
      'precio_objetivo'
  };

  const campo =
    mapaCampos[columna];

  const factor =
    ordenScanner.direccion === 'desc'
      ? -1
      : 1;

  datosActualesMercado =
    [...datosActualesMercado].sort(
      (a, b) => {

        const valorA =
          Number(a?.[campo]) || 0;

        const valorB =
          Number(b?.[campo]) || 0;

        return factor * (valorA - valorB);
      }
    );

  // Limpiamos todos los iconos.
  const iconos = [
    'orden-cambio-icono',
    'orden-analistas-icono',
    'orden-objetivo-icono'
  ];

  iconos.forEach(id => {

    const elemento =
      document.getElementById(id);

    if (elemento) {
      elemento.innerText = '';
    }
  });

  // Activamos solamente el icono correspondiente.
  const iconoActivo =
    document.getElementById(
      `orden-${columna}-icono`
    );

  if (iconoActivo) {

    iconoActivo.innerText =
      ordenScanner.direccion === 'desc'
        ? '▼'
        : '▲';
  }

  renderizarFilasActivos(
    datosActualesMercado
  );
}


// ============================================================
// RENDER DEL SCANNER
// ============================================================

function renderizarFilasActivos(quotes) {

  const tbody =
    document.getElementById(
      'tbl-activos-body'
    );

  if (!tbody) return;

  const soloBroker =
    document
      .getElementById('chk-solo-broker')
      ?.checked;

  const lista =
    soloBroker

      ? quotes.filter(q =>
          tickersBrokerSet.has(
            String(q.symbol || '').toUpperCase()
          )
        )

      : quotes;

  tbody.innerHTML = '';

  if (lista.length === 0) {

    const msg =
      soloBroker
        ? 'Ninguno de estos activos está marcado como de tu broker todavía'
        : 'Sin datos disponibles';

    tbody.innerHTML =
      `<tr>
        <td colspan="5"
            style="text-align:center; color:#787b86;">
          ${msg}
        </td>
      </tr>`;

    return;
  }

  lista.forEach((item, index) => {

    const symbol =
      String(item.symbol || '').toUpperCase();

    const change =
      Number(
        item.regularMarketChangePercent
      ) || 0;

    const numAnalistas =
      Number(
        item.num_analistas
      ) || 0;

    const precioObjetivo =
      Number(
        item.precio_objetivo
      ) || 0;

    const enBroker =
      tickersBrokerSet.has(symbol);

    const tr =
      document.createElement('tr');

    if (
      symbol === activoSeleccionado ||
      index === 0
    ) {
      tr.classList.add('active-row');
    }

    const colorClase =
      change >= 0
        ? 'text-pos'
        : 'text-neg';

    const signo =
      change >= 0
        ? '+'
        : '';

    const analistasTexto =
      numAnalistas > 0
        ? numAnalistas
        : '—';

    const objetivoTexto =
      precioObjetivo > 0
        ? `$${precioObjetivo.toFixed(2)}`
        : '—';

    tr.innerHTML = `

      <td>
        <button
          class="star-btn"
          title="${
            enBroker
              ? 'Quitar de mi broker'
              : 'Marcar como disponible en mi broker'
          }"
          onclick="
            event.stopPropagation();
            toggleBrokerTicker('${symbol}')
          "
        >
          ${enBroker ? '✅' : '➕'}
        </button>
      </td>

      <td style="white-space:nowrap;">
        <b>${symbol}</b>
        <button
          class="star-btn"
          title="Abrir ${symbol} en TradingView"
          aria-label="Abrir ${symbol} en TradingView"
          style="margin-left:5px;"
          onclick="event.stopPropagation(); abrirTradingViewTicker('${symbol}')"
        >
          🔗
        </button>
      </td>

      <td class="${colorClase}">
        ${signo}${change.toFixed(2)}%
      </td>

      <td>
        ${analistasTexto}
      </td>

      <td>
        ${objetivoTexto}
      </td>
    `;

    tr.onclick = () =>
      seleccionarFilaActivo(item, tr);

    tbody.appendChild(tr);
  });

  // Seleccionamos automáticamente el primer activo.
  if (
    !soloBroker &&
    quotes.length > 0
  ) {
    seleccionarFilaActivo(
      quotes[0]
    );
  }
}


// ============================================================
// SELECCIÓN DE ACTIVO
// ============================================================

function seleccionarFilaActivo(item, filaTr) {

  activoSeleccionado =
    item.symbol;

  document
    .querySelectorAll(
      '#tbl-activos-body tr'
    )
    .forEach(r =>
      r.classList.remove('active-row')
    );

  if (filaTr) {
    filaTr.classList.add(
      'active-row'
    );
  }

  const price =
    Number(
      item.regularMarketPrice
    ) || 0;

  const change =
    Number(
      item.regularMarketChangePercent
    ) || 0;

  // AHORA ES EL OBJETIVO REAL DE ANALISTAS.
  // Ya no utilizamos price * 1.15.
  const precioObjetivo =
    Number(
      item.precio_objetivo
    ) || 0;

  const tickerEl =
    document.getElementById(
      'mb-ticker'
    );

  if (tickerEl) {
    tickerEl.innerText =
      item.symbol;
  }

  const precioEl =
    document.getElementById(
      'mb-precio'
    );

  if (precioEl) {

    precioEl.innerText =
      price > 0
        ? `$${price.toFixed(2)}`
        : '—';
  }

  const mbUpside =
    document.getElementById(
      'mb-upside'
    );

  if (mbUpside) {

    mbUpside.innerText =
      `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;

    mbUpside.className =
      `val ${
        change >= 0
          ? 'text-pos'
          : 'text-neg'
      }`;
  }

  const targetEl =
    document.getElementById(
      'mb-target'
    );

  if (targetEl) {

    targetEl.innerText =
      precioObjetivo > 0
        ? `$${precioObjetivo.toFixed(2)}`
        : '—';
  }

  renderGraficoTV(
    item.symbol,
    timeframeSeleccionado
  );
}


// ============================================================
// TRADINGVIEW - SCANNER
// ============================================================

function renderGraficoTV(symbol, interval) {

  const container =
    document.getElementById(
      'tv_chart_container'
    );

  if (!container) return;

  container.innerHTML = '';

  if (
    typeof TradingView !== 'undefined'
  ) {

    new TradingView.widget(
      opcionesGraficoCompleto(
        symbol,
        interval,
        'tv_chart_container',
        ESTUDIOS_MME
      )
    );
  }
}


function cambiarTimeframe(tf) {

  timeframeSeleccionado = tf;

  renderGraficoTV(
    activoSeleccionado,
    timeframeSeleccionado
  );
}


// ============================================================
// TICKERS DE TU BROKER
// ============================================================

let tickersBrokerSet = new Set();


async function cargarTickersBroker() {

  const lista =
    await DB.getBrokerTickers();

  tickersBrokerSet =
    new Set(
      lista.map(
        t => t.toUpperCase()
      )
    );
}


async function toggleBrokerTicker(ticker) {

  const t =
    ticker.toUpperCase();

  try {

    if (tickersBrokerSet.has(t)) {

      await DB.removeBrokerTicker(t);
      tickersBrokerSet.delete(t);

    } else {

      await DB.addBrokerTicker(t);
      tickersBrokerSet.add(t);
    }

  } catch (error) {

    alert(
      '❌ No se pudo actualizar el marcado del broker.'
    );

    return;
  }

  // Redibuja la vista actual
  // (búsqueda o listado normal).
  const textoBusqueda =
    document
      .getElementById(
        'inp-buscar-universo'
      )
      ?.value || '';

  if (textoBusqueda.trim()) {

    buscarEnUniverso(
      textoBusqueda
    );

  } else if (
    datosActualesMercado.length > 0
  ) {

    renderizarFilasActivos(
      datosActualesMercado
    );
  }
}


function onCambioFiltroBroker() {

  const textoBusqueda =
    document
      .getElementById(
        'inp-buscar-universo'
      )
      ?.value || '';

  if (textoBusqueda.trim()) {

    buscarEnUniverso(
      textoBusqueda
    );

  } else {

    renderizarFilasActivos(
      datosActualesMercado
    );
  }
}


// ============================================================
// UNIVERSO COMPLETO
// ============================================================

let universoCompleto = null;
let universoCargando = null;


async function obtenerUniverso() {

  if (universoCompleto) {
    return universoCompleto;
  }

  if (universoCargando) {
    return universoCargando;
  }

  universoCargando = (async () => {

    try {

      const url =
        `${SUPABASE_URL}/functions/v1/market-screener?type=universo`;

      const res =
        await fetch(url, {
          headers: {
            'Authorization':
              `Bearer ${await obtenerTokenSesion()}`
          }
        });

      if (!res.ok) {
        return [];
      }

      const data =
        await res.json();

      universoCompleto =
        Array.isArray(data)
          ? data
          : [];

      return universoCompleto;

    } catch (error) {

      console.error(
        'Error al cargar el universo de tickers:',
        error
      );

      return [];
    }

  })();

  return universoCargando;
}


let debounceBusquedaUniverso = null;


function buscarEnUniverso(query) {

  clearTimeout(
    debounceBusquedaUniverso
  );

  debounceBusquedaUniverso =
    setTimeout(
      () => ejecutarBusquedaUniverso(query),
      350
    );
}


async function ejecutarBusquedaUniverso(query) {

  const tbody =
    document.getElementById(
      'tbl-activos-body'
    );

  if (!tbody) return;

  const texto =
    query.trim().toLowerCase();

  if (!texto) {

    if (
      datosActualesMercado.length > 0
    ) {

      renderizarFilasActivos(
        datosActualesMercado
      );

    } else {

      cargarListaMercadoReal();
    }

    return;
  }

  tbody.innerHTML =
    '<tr>' +
    '<td colspan="5" style="text-align:center; color:#787b86;">' +
    'Buscando...' +
    '</td>' +
    '</tr>';

  const universo =
    await obtenerUniverso();

  const soloBroker =
    document
      .getElementById(
        'chk-solo-broker'
      )
      ?.checked;

  let coincidencias =
    universo.filter(it => {

      const symbol =
        String(it.symbol || '')
          .toLowerCase();

      const name =
        String(it.name || '')
          .toLowerCase();

      return (
        symbol.includes(texto) ||
        name.includes(texto)
      );
    });

  if (soloBroker) {

    coincidencias =
      coincidencias.filter(
        it =>
          tickersBrokerSet.has(
            String(it.symbol || '')
              .toUpperCase()
          )
      );
  }

  coincidencias =
    coincidencias.slice(0, 50);

  tbody.innerHTML = '';

  if (coincidencias.length === 0) {

    const msg =
      soloBroker
        ? 'Sin resultados marcados como tu broker para esta búsqueda'
        : 'Sin resultados';

    tbody.innerHTML =
      `<tr>
        <td colspan="5"
            style="text-align:center; color:#787b86;">
          ${msg}
        </td>
      </tr>`;

    return;
  }

  coincidencias.forEach(item => {

    const symbol =
      String(item.symbol || '')
        .toUpperCase();

    const enBroker =
      tickersBrokerSet.has(symbol);

    const tr =
      document.createElement('tr');

    // IMPORTANTE:
    // La búsqueda mantiene las mismas 5 columnas:
    //
    // ⭐ | Ticker | Cambio | Analistas | P. Objetivo
    //
    // El universo solamente contiene identificación del activo,
    // por lo que los datos que no tengamos se muestran como —.

    tr.innerHTML = `

      <td>
        <button
          class="star-btn"
          title="${
            enBroker
              ? 'Quitar de mi broker'
              : 'Marcar como disponible en mi broker'
          }"
          onclick="
            event.stopPropagation();
            toggleBrokerTicker('${symbol}')
          "
        >
          ${enBroker ? '✅' : '➕'}
        </button>
      </td>

      <td style="white-space:nowrap;">
        <b>${symbol}</b>
        <button
          class="star-btn"
          title="Abrir ${symbol} en TradingView"
          aria-label="Abrir ${symbol} en TradingView"
          style="margin-left:5px;"
          onclick="event.stopPropagation(); abrirTradingViewTicker('${symbol}')"
        >
          🔗
        </button>
      </td>

      <td style="color:#787b86;">
        —
      </td>

      <td style="color:#787b86;">
        —
      </td>

      <td style="color:#787b86;">
        —
      </td>
    `;

    tr.onclick = () =>
      seleccionarActivoUniverso(
        item,
        tr
      );

    tbody.appendChild(tr);
  });
}


function seleccionarActivoUniverso(
  item,
  filaTr
) {

  activoSeleccionado =
    item.symbol;

  document
    .querySelectorAll(
      '#tbl-activos-body tr'
    )
    .forEach(r =>
      r.classList.remove(
        'active-row'
      )
    );

  if (filaTr) {
    filaTr.classList.add(
      'active-row'
    );
  }

  const tickerEl =
    document.getElementById(
      'mb-ticker'
    );

  if (tickerEl) {
    tickerEl.innerText =
      item.symbol;
  }

  const precioEl =
    document.getElementById(
      'mb-precio'
    );

  if (precioEl) {
    precioEl.innerText = '—';
  }

  const mbUpside =
    document.getElementById(
      'mb-upside'
    );

  if (mbUpside) {

    mbUpside.innerText =
      '—';

    mbUpside.className =
      'val';
  }

  const targetEl =
    document.getElementById(
      'mb-target'
    );

  if (targetEl) {
    targetEl.innerText = '—';
  }

  renderGraficoTV(
    item.symbol,
    timeframeSeleccionado
  );
}


// ============================================================
// 5. NAVEGACIÓN Y CÁLCULO DE RIESGO
// ============================================================

function cambiarPestana(
  tabId,
  btn
) {

  document
    .querySelectorAll('.tab-content')
    .forEach(tc =>
      tc.classList.remove('active')
    );

  document
    .querySelectorAll('.tab-btn')
    .forEach(tb =>
      tb.classList.remove('active')
    );

  const targetTab =
    document.getElementById(tabId);

  if (targetTab) {
    targetTab.classList.add('active');
  }

  if (btn) {
    btn.classList.add('active');
  }

  if (tabId === 'tab-scanner') {

    renderGraficoTV(
      activoSeleccionado,
      timeframeSeleccionado
    );

  } else if (
    tabId === 'tab-seguimiento'
  ) {

    cargarPestanaSeguimiento();

  } else if (
    tabId === 'tab-portafolio'
  ) {

    renderizarPortafolio();

  } else if (
    tabId === 'tab-fiscal'
  ) {

    cargarPestanaFiscal();

  } else if (
    tabId === 'tab-divergencias'
  ) {

    cargarPestanaDivergencias();

  }  else if (
    tabId === 'tab-intradia'
  ) {

    cargarPestanaIntradia();

  } else if (
    tabId === 'tab-patrimonio'
  ) {

    cargarPestanaPatrimonio();
    }
    
}


function recalcularRisk() {

  const pe =
    parseFloat(
      document.getElementById('inp-pe')?.value
    ) || 0;

  const sl =
    parseFloat(
      document.getElementById('inp-sl')?.value
    ) || 0;

  const tp =
    parseFloat(
      document.getElementById('inp-tp')?.value
    ) || 0;

  if (
    pe > 0 &&
    sl > 0 &&
    tp > 0
  ) {

    const riesgo =
      Math.abs(pe - sl);

    const beneficio =
      Math.abs(tp - pe);

    if (riesgo === 0) return;

    const rr =
      (beneficio / riesgo).toFixed(2);

    const txtRr =
      document.getElementById('txt-rr');

    const mbRr =
      document.getElementById('mb-rr');

    if (txtRr) {

      txtRr.innerText =
        `1:${rr}`;

      txtRr.style.color =
        rr >= 2
          ? 'var(--pos-green)'
          : 'var(--neg-red)';
    }

    if (mbRr) {
      mbRr.innerText =
        `1:${rr}`;
    }
  }
}


// ============================================================
// HELPER: COTIZACIONES
// ============================================================

async function obtenerCotizaciones(
  tickersArray
) {

  const cotizaciones = {};

  if (
    !tickersArray ||
    tickersArray.length === 0
  ) {
    return cotizaciones;
  }

  try {

    const tickers =
      [...new Set(tickersArray)]
        .join(',');

    const url =
      `${SUPABASE_URL}/functions/v1/market-screener?type=quote&symbols=${encodeURIComponent(tickers)}`;

    const res =
      await fetch(url, {
        headers: {
          'Authorization':
            `Bearer ${await obtenerTokenSesion()}`
        }
      });

    if (res.ok) {

      const quotes =
        await res.json();

      quotes.forEach(q => {

        cotizaciones[q.symbol] =
          q;
      });

      if (quotes.length === 0) {

        console.warn(
          'obtenerCotizaciones: la función respondió OK pero sin datos para',
          tickers
        );
      }

    } else {

      const detalle =
        await res.json()
          .catch(() => ({}));

      console.error(
        `obtenerCotizaciones: la función respondió ${res.status}`,
        detalle
      );
    }

  } catch (error) {

    console.error(
      'Error al obtener cotizaciones:',
      error
    );
  }

  return cotizaciones;
}


// ============================================================
// TIPO DE CAMBIO EUR/USD
// ============================================================

const cacheTipoCambio = {};


async function obtenerTipoCambioEURUSD(
  fechaISO
) {

  const fecha =
    (fechaISO ||
      new Date().toISOString())
      .slice(0, 10);

  if (
    cacheTipoCambio[fecha]
  ) {
    return cacheTipoCambio[fecha];
  }

  try {

    const res =
      await fetch(
        `https://api.frankfurter.dev/v1/${fecha}?from=USD&to=EUR`
      );

    if (!res.ok) return null;

    const data =
      await res.json();

    const rate =
      data?.rates?.EUR;

    if (rate) {

      cacheTipoCambio[fecha] =
        rate;

      return rate;
    }

    return null;

  } catch (error) {

    console.error(
      'Error al obtener el tipo de cambio EUR/USD:',
      error
    );

    return null;
  }
}


// ============================================================
// 6. PORTAFOLIO
// ============================================================

let activoPortafolioSeleccionado = null;


async function guardarEnPortafolio() {

  if (!activoSeguimientoSeleccionado) {

    alert(
      'Selecciona primero un activo de tu Lista de Seguimiento.'
    );

    return;
  }

  const cot =
    ultimasCotizacionesSeguimiento[
      activoSeguimientoSeleccionado
    ] || {};

  const tipoCambioEntrada =
    await obtenerTipoCambioEURUSD(
      new Date().toISOString()
    );

  const posicion = {

    ticker:
      activoSeguimientoSeleccionado,

    entry:
      parseFloat(
        document.getElementById('inp-pe')?.value
      ) || 0,

    sl:
      parseFloat(
        document.getElementById('inp-sl')?.value
      ) || 0,

    tp:
      parseFloat(
        document.getElementById('inp-tp')?.value
      ) || 0,

    tipo:
      document.getElementById('op-tipo')?.value ||
      "Long",

    cantidad:
      parseFloat(
        document.getElementById('inp-cantidad')?.value
      ) || 1,

    precioCreacion:
      cot.regularMarketPrice ||
      parseFloat(
        document.getElementById('inp-pe')?.value
      ) ||
      0,

    tipoCambioEntrada
  };

  try {

    await DB.addPosition(
      posicion
    );

    alert(
      `✅ ${activoSeguimientoSeleccionado} guardado en tu portafolio.`
    );

    await renderizarPortafolio();

  } catch (error) {

    alert(
      '❌ No se pudo guardar en Supabase. Revisa la consola del navegador.'
    );
  }
}


// Alta manual de una operación directamente desde Mi Portafolio
async function agregarOperacionManual() {

  const ticker =
    (
      document.getElementById(
        'man-ticker'
      )?.value || ''
    )
      .trim()
      .toUpperCase();

  const tipo =
    document.getElementById(
      'man-tipo'
    )?.value ||
    'Long';

  const cantidad =
    parseFloat(
      document.getElementById(
        'man-cantidad'
      )?.value
    ) || 1;

  const entry =
    parseFloat(
      document.getElementById(
        'man-entry'
      )?.value
    ) || 0;

  const sl =
    parseFloat(
      document.getElementById(
        'man-sl'
      )?.value
    ) || 0;

  const tp =
    parseFloat(
      document.getElementById(
        'man-tp'
      )?.value
    ) || 0;

  if (
    !ticker ||
    entry <= 0
  ) {

    alert(
      'Introduce al menos un ticker y un precio de entrada.'
    );

    return;
  }

  let precioActual =
    entry;

  const cotizaciones =
    await obtenerCotizaciones([
      ticker
    ]);

  if (
    cotizaciones[ticker]
      ?.regularMarketPrice
  ) {

    precioActual =
      cotizaciones[ticker]
        .regularMarketPrice;
  }

  const tipoCambioEntrada =
    await obtenerTipoCambioEURUSD(
      new Date().toISOString()
    );

  try {

    await DB.addPosition({
      ticker,
      tipo,
      entry,
      sl,
      tp,
      cantidad,
      precioCreacion:
        precioActual,
      tipoCambioEntrada
    });

    alert(
      `✅ Operación de ${ticker} añadida manualmente.`
    );

    await renderizarPortafolio();

  } catch (error) {

    alert(
      '❌ No se pudo guardar la operación.'
    );
  }
}


// Comprueba el precio actual de cada operación abierta
async function verificarEstadoOperaciones() {

  const posiciones =
    await DB.getPositions();

  const abiertas =
    posiciones.filter(
      p => p.estado !== 'CERRADA'
    );

  if (abiertas.length === 0) {
    return;
  }

  const cotizaciones =
    await obtenerCotizaciones(
      abiertas.map(
        p => p.ticker
      )
    );

  for (const pos of abiertas) {

    const cot =
      cotizaciones[pos.ticker];

    if (
      !cot ||
      !cot.regularMarketPrice
    ) {
      continue;
    }

    const precioActual =
      cot.regularMarketPrice;

    let nuevoEstado =
      pos.estado;

    let nuevoResultado =
      pos.resultado;

    let closePrice =
      null;

    if (
      nuevoEstado === 'PENDIENTE'
    ) {

      const precioBase =
        Number(pos.precio_creacion) ||
        Number(pos.entry);

      const entry =
        Number(pos.entry);

      const tocoEntrada =
        precioBase === entry ||
        (
          precioBase < entry
            ? precioActual >= entry
            : precioActual <= entry
        );

      if (tocoEntrada) {
        nuevoEstado = 'ACTIVA';
      }
    }

    if (
      nuevoEstado === 'ACTIVA'
    ) {

      const esLong =
        pos.tipo !== 'Short';

      if (esLong) {

        if (
          precioActual >= Number(pos.tp)
        ) {

          nuevoEstado =
            'CERRADA';

          nuevoResultado =
            'GANADORA';

          closePrice =
            precioActual;

        } else if (
          precioActual <= Number(pos.sl)
        ) {

          nuevoEstado =
            'CERRADA';

          nuevoResultado =
            'PERDEDORA';

          closePrice =
            precioActual;
        }

      } else {

        if (
          precioActual <= Number(pos.tp)
        ) {

          nuevoEstado =
            'CERRADA';

          nuevoResultado =
            'GANADORA';

          closePrice =
            precioActual;

        } else if (
          precioActual >= Number(pos.sl)
        ) {

          nuevoEstado =
            'CERRADA';

          nuevoResultado =
            'PERDEDORA';

          closePrice =
            precioActual;
        }
      }
    }

    if (
      nuevoEstado !== pos.estado
    ) {

      const fechaCierre =
        new Date().toISOString();

      const tipoCambioCierre =
        nuevoEstado === 'CERRADA'
          ? await obtenerTipoCambioEURUSD(
              fechaCierre
            )
          : null;

      await DB.updatePosition(
        pos.id,
        {
          estado: nuevoEstado,
          resultado: nuevoResultado,
          close_price: closePrice,
          closed_at:
            nuevoEstado === 'CERRADA'
              ? fechaCierre
              : null,
          tipo_cambio_cierre:
            tipoCambioCierre
        }
      );
    }
  }
}


function estadoLabel(item) {

  if (
    item.estado === 'PENDIENTE'
  ) {
    return '🕓 Pendiente';
  }

  if (
    item.estado === 'ACTIVA'
  ) {
    return '🟢 Activa';
  }

  if (
    item.estado === 'CERRADA' &&
    item.resultado === 'GANADORA'
  ) {
    return '✅ Ganadora';
  }

  if (
    item.estado === 'CERRADA' &&
    item.resultado === 'PERDEDORA'
  ) {
    return '❌ Perdedora';
  }

  return item.estado || '-';
}


async function renderizarPortafolio() {

  const contenedor =
    document.getElementById(
      'tab-portafolio'
    );

  if (!contenedor) return;

  contenedor.innerHTML =
    '<p style="color:#787b86; padding:20px;">' +
    'Comprobando precios y cargando portafolio...' +
    '</p>';

  await verificarEstadoOperaciones();

  const portafolio =
    await DB.getPositions();

  let html = `

    <div style="
      display:flex;
      flex-direction:column;
      gap:15px;
      height:calc(100vh - 110px);
    ">

      <div
        class="side-card"
        style="flex:0 0 auto;"
      >

        <div style="
          display:flex;
          justify-content:space-between;
          align-items:center;
        ">

          <h4 style="
            margin:0;
            color:#fff;
          ">
            ➕ Añadir operación manual
          </h4>

          <button
            onclick="renderizarPortafolio()"
            style="
              background:none;
              border:none;
              color:#787b86;
              cursor:pointer;
            "
            title="Verificar precios ahora"
          >
            🔄
          </button>

        </div>

        <div
          class="risk-bar"
          style="margin:0;"
        >

          <label>Ticker:</label>

          <input
            type="text"
            id="man-ticker"
            placeholder="AAPL"
            style="text-transform:uppercase;"
          >

          <label>Tipo:</label>

          <select id="man-tipo">
            <option value="Long">📈 Long</option>
            <option value="Short">📉 Short</option>
          </select>

          <label>Cantidad:</label>

          <input
            type="number"
            id="man-cantidad"
            step="1"
            min="1"
            value="1"
          >

          <label>Entrada:</label>

          <input
            type="number"
            id="man-entry"
            step="0.01"
          >

          <label>Stop Loss:</label>

          <input
            type="number"
            id="man-sl"
            step="0.01"
          >

          <label>Take Profit:</label>

          <input
            type="number"
            id="man-tp"
            step="0.01"
          >

          <button
            class="btn-primary"
            onclick="agregarOperacionManual()"
            style="margin-left:auto;"
          >
            ➕ Añadir
          </button>

        </div>

      </div>
  `;

  if (
    portafolio.length === 0
  ) {

    html += `

      <div
        class="side-card"
        style="flex:1;"
      >

        <p style="color:#787b86;">
          No tienes posiciones guardadas aún.
        </p>

      </div>

    </div>
    `;

    contenedor.innerHTML =
      html;

    return;
  }

  const abiertas =
    portafolio.filter(
      p => p.estado !== 'CERRADA'
    );

  const cerradas =
    portafolio.filter(
      p => p.estado === 'CERRADA'
    );

  const totalInvertido =
    abiertas.reduce(
      (s, p) =>
        s +
        (
          Number(p.entry) *
          Number(p.cantidad)
        ),
      0
    );

  const pnlRealizado =
    cerradas.reduce(
      (s, p) => {

        const factor =
          p.tipo === 'Short'
            ? -1
            : 1;

        return (
          s +
          (
            Number(p.close_price) -
            Number(p.entry)
          ) *
          Number(p.cantidad) *
          factor
        );
      },
      0
    );

  html += `

    <div
      class="metrics-bar"
      style="flex:0 0 auto;"
    >

      <div class="m-item">
        <span class="lbl">
          CAPITAL INVERTIDO (ABIERTAS)
        </span>
        <span class="val">
          $${totalInvertido.toFixed(2)}
        </span>
      </div>

      <div class="m-item">
        <span class="lbl">
          P&amp;L REALIZADO (CERRADAS)
        </span>
        <span class="val ${
          pnlRealizado >= 0
            ? 'text-pos'
            : 'text-neg'
        }">
          ${
            pnlRealizado >= 0
              ? '+'
              : ''
          }$${pnlRealizado.toFixed(2)}
        </span>
      </div>

      <div class="m-item">
        <span class="lbl">
          OPERACIONES ABIERTAS
        </span>
        <span class="val">
          ${abiertas.length}
        </span>
      </div>

      <div class="m-item">
        <span class="lbl">
          OPERACIONES CERRADAS
        </span>
        <span class="val">
          ${cerradas.length}
        </span>
      </div>

    </div>

    <div
      class="side-card"
      style="flex:0 1 auto; max-height:40%;"
    >

      <div class="table-scroll">

        <table
          class="mini-table"
          style="min-width:900px;"
        >

          <thead>
            <tr>
              <th>Fecha</th>
              <th>Ticker</th>
              <th>Tipo</th>
              <th>Cantidad</th>
              <th>Entrada</th>
              <th>Total Invertido</th>
              <th>Stop Loss</th>
              <th>Take Profit</th>
              <th>Estado</th>
              <th>Acción</th>
            </tr>
          </thead>

          <tbody id="tbl-portafolio-body">
  `;

  portafolio.forEach(item => {

    const fecha =
      item.created_at
        ? new Date(
            item.created_at
          ).toLocaleDateString()
        : '-';

    const totalInvertidoFila =
      Number(item.entry) *
      Number(item.cantidad);

    const botonCerrar =
      item.estado !== 'CERRADA'

        ? `<button
            class="btn-secondary"
            style="
              padding:4px 8px;
              font-size:11px;
            "
            onclick="
              event.stopPropagation();
              cerrarOperacionManual(
                ${item.id},
                ${item.entry},
                '${item.tipo}'
              )
            "
          >
            Cerrar
          </button>`

        : '';

    const selectorEstado =
      item.estado === 'CERRADA'

        ? estadoLabel(item)

        : `<select
            onclick="event.stopPropagation();"
            onchange="
              event.stopPropagation();
              cambiarEstadoManual(
                ${item.id},
                this.value
              )
            "
            style="
              background:#2a2e39;
              color:#fff;
              border:1px solid #363c4e;
              border-radius:3px;
              padding:2px 4px;
              font-size:11px;
            "
          >

            <option
              value="PENDIENTE"
              ${
                item.estado === 'PENDIENTE'
                  ? 'selected'
                  : ''
              }
            >
              🕓 Pendiente
            </option>

            <option
              value="ACTIVA"
              ${
                item.estado === 'ACTIVA'
                  ? 'selected'
                  : ''
              }
            >
              🟢 Activa
            </option>

          </select>`;

    html += `

      <tr
        data-ticker="${item.ticker}"
        onclick="
          seleccionarOperacionPortafolio(
            '${item.ticker}'
          )
        "
      >

        <td>${fecha}</td>

        <td>
          <b>${item.ticker}</b>
        </td>

        <td>${item.tipo}</td>

        <td>${item.cantidad}</td>

        <td>
          $${Number(item.entry).toFixed(2)}
        </td>

        <td>
          $${totalInvertidoFila.toFixed(2)}
        </td>

        <td class="text-neg">
          $${Number(item.sl).toFixed(2)}
        </td>

        <td class="text-pos">
          $${Number(item.tp).toFixed(2)}
        </td>

        <td>
          ${selectorEstado}
        </td>

        <td style="display:flex; gap:4px;">

          ${botonCerrar}

          <button
            style="
              background:var(--neg-red);
              color:#fff;
              border:none;
              padding:4px 8px;
              border-radius:3px;
              cursor:pointer;
              font-size:11px;
            "
            onclick="
              event.stopPropagation();
              eliminarDelPortafolio(
                ${item.id}
              )
            "
          >
            Eliminar
          </button>

        </td>

      </tr>
    `;
  });

  html += `

          </tbody>

        </table>

      </div>

    </div>

    <div
      class="chart-card"
      style="flex:1; min-height:0;"
    >

      <div class="metrics-bar">

        <div class="m-item">

          <span class="lbl">
            OPERACIÓN
          </span>

          <span
            class="val"
            id="pf-ticker"
          >
            ---
          </span>

        </div>

      </div>

      <div
        id="tv_chart_portafolio"
        class="tv-chart"
      ></div>

    </div>

  </div>
  `;

  contenedor.innerHTML =
    html;

  const tickerAMostrar =
    activoPortafolioSeleccionado ||
    portafolio[0].ticker;

  seleccionarOperacionPortafolio(
    tickerAMostrar
  );
}


function seleccionarOperacionPortafolio(
  ticker
) {

  activoPortafolioSeleccionado =
    ticker;

  document
    .querySelectorAll(
      '#tbl-portafolio-body tr'
    )
    .forEach(r => {

      r.classList.toggle(
        'active-row',
        r.getAttribute(
          'data-ticker'
        ) === ticker
      );
    });

  const tickerEl =
    document.getElementById(
      'pf-ticker'
    );

  if (tickerEl) {
    tickerEl.innerText =
      ticker;
  }

  renderGraficoPortafolio(
    ticker
  );
}


function renderGraficoPortafolio(
  symbol
) {

  const container =
    document.getElementById(
      'tv_chart_portafolio'
    );

  if (!container) return;

  container.innerHTML = '';

  if (
    typeof TradingView !== 'undefined'
  ) {

    new TradingView.widget(
      opcionesGraficoCompleto(
        symbol,
        'D',
        'tv_chart_portafolio'
      )
    );
  }
}


async function cambiarEstadoManual(
  id,
  nuevoEstado
) {

  await DB.updatePosition(
    id,
    {
      estado: nuevoEstado
    }
  );

  await renderizarPortafolio();
}


async function eliminarDelPortafolio(
  id
) {

  await DB.deletePosition(id);

  await renderizarPortafolio();
}


async function cerrarOperacionManual(
  id,
  entry,
  tipo
) {

  const precioStr =
    prompt(
      '¿A qué precio cierras esta operación?'
    );

  if (precioStr === null) {
    return;
  }

  const closePrice =
    parseFloat(
      precioStr.replace(',', '.')
    );

  if (
    isNaN(closePrice) ||
    closePrice <= 0
  ) {

    alert(
      'Precio no válido.'
    );

    return;
  }

  const esLong =
    tipo !== 'Short';

  const ganadora =
    esLong
      ? closePrice > entry
      : closePrice < entry;

  const fechaCierre =
    new Date().toISOString();

  const tipoCambioCierre =
    await obtenerTipoCambioEURUSD(
      fechaCierre
    );

  await DB.updatePosition(
    id,
    {
      estado: 'CERRADA',
      resultado:
        ganadora
          ? 'GANADORA'
          : 'PERDEDORA',
      close_price:
        closePrice,
      closed_at:
        fechaCierre,
      tipo_cambio_cierre:
        tipoCambioCierre
    }
  );

  await renderizarPortafolio();
}


// ============================================================
// 7. LISTA DE SEGUIMIENTO
// ============================================================

let seguimientoTabCargada = false;
let activoSeguimientoSeleccionado = null;
let ultimasCotizacionesSeguimiento = {};


async function cargarPestanaSeguimiento() {

  const container =
    document.getElementById(
      'tab-seguimiento'
    );

  if (!container) return;

  if (!seguimientoTabCargada) {

    try {

      const response =
        await fetch(
          'tabs/tab2.html'
        );

      if (!response.ok) {

        throw new Error(
          'No se pudo cargar tabs/tab2.html'
        );
      }

      container.innerHTML =
        await response.text();

      seguimientoTabCargada =
        true;

    } catch (error) {

      console.error(
        'Error cargando la pestaña de seguimiento:',
        error
      );

      container.innerHTML =
        '<p style="color:var(--neg-red); padding:20px;">' +
        'Error al cargar tabs/tab2.html. Revisa la ruta.' +
        '</p>';

      return;
    }
  }

  await cargarListaSeguimiento();
}


async function agregarASeguimiento() {

  if (!activoSeleccionado) {
    return;
  }

  try {

    await DB.addToWatchlist(
      activoSeleccionado
    );

    alert(
      `👀 ${activoSeleccionado} añadido a tu Lista de Seguimiento.`
    );

  } catch (error) {

    alert(
      '❌ No se pudo añadir a la lista de seguimiento.'
    );
  }
}


async function agregarManualSeguimiento() {

  const input =
    document.getElementById(
      'inp-ticker-manual-seg'
    );

  const ticker =
    (
      input?.value || ''
    )
      .trim()
      .toUpperCase();

  if (!ticker) return;

  try {

    await DB.addToWatchlist(
      ticker
    );

    if (input) {
      input.value = '';
    }

    await cargarListaSeguimiento();

  } catch (error) {

    alert(
      '❌ No se pudo añadir el ticker.'
    );
  }
}


async function cargarListaSeguimiento() {

  const tbody =
    document.getElementById(
      'tbl-seguimiento-body'
    );

  if (!tbody) return;

  tbody.innerHTML =
    '<tr>' +
    '<td colspan="5" style="text-align:center; color:#787b86;">' +
    'Cargando...' +
    '</td>' +
    '</tr>';

  const items =
    await DB.getWatchlist();

  if (items.length === 0) {

    tbody.innerHTML =
      '<tr>' +
      '<td colspan="5" style="text-align:center; color:#787b86;">' +
      'Aún no sigues ningún activo. Añádelo desde el Scanner o escribe un ticker arriba.' +
      '</td>' +
      '</tr>';

    return;
  }

  const cotizaciones =
    await obtenerCotizaciones(
      items.map(
        i => i.ticker
      )
    );

  tbody.innerHTML = '';

  const filasPorTicker = {};

  items.forEach(
    (item, index) => {

      const cot =
        cotizaciones[item.ticker] ||
        {};

      const price =
        cot.regularMarketPrice ||
        0;

      const entrada =
        item.precio_entrada;

      const tr =
        document.createElement('tr');

      if (
        item.ticker ===
          activoSeguimientoSeleccionado ||
        (
          index === 0 &&
          !activoSeguimientoSeleccionado
        )
      ) {

        tr.classList.add(
          'active-row'
        );
      }

      tr.innerHTML = `

        <td>

          <button
            class="star-btn"
            onclick="
              event.stopPropagation();
              toggleFavoritoSeguimiento(
                '${item.ticker}',
                ${!!item.favorito}
              )
            "
          >
            ${
              item.favorito
                ? '⭐'
                : '☆'
            }
          </button>

        </td>

        <td>
          <b>${item.ticker}</b>
        </td>

        <td>
          $${price.toFixed(2)}
        </td>

        <td>

          <input
            type="number"
            step="0.01"
            value="${entrada ?? ''}"
            placeholder="—"
            style="
              width:70px;
              background:#2a2e39;
              color:#fff;
              border:1px solid #363c4e;
              border-radius:3px;
              padding:2px 4px;
              font-size:11px;
            "
            onclick="event.stopPropagation();"
            onchange="
              guardarPrecioEntrada(
                '${item.ticker}',
                this.value
              )
            "
          >

        </td>

        <td>

          <button
            class="star-btn"
            title="Abrir en TradingView"
            onclick="
              event.stopPropagation();
              window.open(
                'https://es.tradingview.com/chart/ZdAlHYYW/?symbol=' +
                '${item.ticker}',
                '_blank'
              )
            "
          >
            🔗
          </button>

          <button
            class="star-btn"
            title="Eliminar"
            onclick="
              event.stopPropagation();
              eliminarDeSeguimiento(
                '${item.ticker}'
              )
            "
          >
            🗑️
          </button>

        </td>
      `;

      tr.onclick = () =>
        seleccionarActivoSeguimiento(
          item.ticker,
          tr
        );

      filasPorTicker[item.ticker] =
        tr;

      tbody.appendChild(tr);
    }
  );

  ultimasCotizacionesSeguimiento =
    cotizaciones;

  const tickerActivo =
    activoSeguimientoSeleccionado ||
    items[0].ticker;

  seleccionarActivoSeguimiento(
    tickerActivo,
    filasPorTicker[tickerActivo]
  );
}


function seleccionarActivoSeguimiento(
  ticker,
  filaTr
) {

  activoSeguimientoSeleccionado =
    ticker;

  document
    .querySelectorAll(
      '#tbl-seguimiento-body tr'
    )
    .forEach(r =>
      r.classList.remove(
        'active-row'
      )
    );

  if (filaTr) {
    filaTr.classList.add(
      'active-row'
    );
  }

  const tickerEl =
    document.getElementById(
      'sg-ticker'
    );

  if (tickerEl) {
    tickerEl.innerText =
      ticker;
  }

  const cot =
    ultimasCotizacionesSeguimiento[
      ticker
    ] || {};

  const price =
    cot.regularMarketPrice ||
    0;

  const change =
    cot.regularMarketChangePercent ||
    0;

  const precioEl =
    document.getElementById(
      'sg-precio'
    );

  if (precioEl) {

    precioEl.innerText =
      `$${price.toFixed(2)}`;
  }

  const cambioEl =
    document.getElementById(
      'sg-cambio'
    );

  if (cambioEl) {

    cambioEl.innerText =
      `${
        change >= 0
          ? '+'
          : ''
      }${change.toFixed(2)}%`;

    cambioEl.className =
      `val ${
        change >= 0
          ? 'text-pos'
          : 'text-neg'
      }`;
  }

  if (price > 0) {

    const targetEstimado =
      price * 1.15;

    const peEl =
      document.getElementById(
        'inp-pe'
      );

    const slEl =
      document.getElementById(
        'inp-sl'
      );

    const tpEl =
      document.getElementById(
        'inp-tp'
      );

    if (peEl) {
      peEl.value =
        price.toFixed(2);
    }

    if (slEl) {
      slEl.value =
        (price * 0.95)
          .toFixed(2);
    }

    if (tpEl) {
      tpEl.value =
        targetEstimado.toFixed(2);
    }

    recalcularRisk();
  }

  renderGraficoSeguimiento(
    ticker
  );
}


async function toggleFavoritoSeguimiento(
  ticker,
  favoritoActual
) {

  await DB.toggleFavorito(
    ticker,
    !favoritoActual
  );

  await cargarListaSeguimiento();
}


async function guardarPrecioEntrada(
  ticker,
  valor
) {

  const precio =
    parseFloat(valor);

  await DB.setPrecioEntrada(
    ticker,
    isNaN(precio)
      ? null
      : precio
  );

  await cargarListaSeguimiento();
}


async function eliminarDeSeguimiento(
  ticker
) {

  await DB.removeFromWatchlist(
    ticker
  );

  if (
    activoSeguimientoSeleccionado ===
    ticker
  ) {
    activoSeguimientoSeleccionado =
      null;
  }

  await cargarListaSeguimiento();
}


// Gráfico TradingView completo para seguimiento
function renderGraficoSeguimiento(
  symbol
) {

  const container =
    document.getElementById(
      'tv_chart_seguimiento'
    );

  if (!container) return;

  container.innerHTML = '';

  if (
    typeof TradingView !== 'undefined'
  ) {

    new TradingView.widget(
      opcionesGraficoCompleto(
        symbol,
        'D',
        'tv_chart_seguimiento',
        ESTUDIOS_MME
      )
    );
  }
}


// ============================================================
// 8. CONTROL FISCAL
// ============================================================

let fiscalTabCargada = false;
let ultimoInformeFiscal = [];


async function cargarPestanaFiscal() {

  const container =
    document.getElementById(
      'tab-fiscal'
    );

  if (!container) return;

  if (!fiscalTabCargada) {

    try {

      const response =
        await fetch(
          'tabs/tab3.html'
        );

      if (!response.ok) {

        throw new Error(
          'No se pudo cargar tabs/tab3.html'
        );
      }

      container.innerHTML =
        await response.text();

      fiscalTabCargada =
        true;

      const selAnio =
        document.getElementById(
          'sel-fiscal-anio'
        );

      const anioActual =
        new Date().getFullYear();

      for (
        let a = anioActual;
        a >= anioActual - 5;
        a--
      ) {

        const opt =
          document.createElement(
            'option'
          );

        opt.value = a;
        opt.textContent = a;

        selAnio.appendChild(
          opt
        );
      }

    } catch (error) {

      console.error(
        'Error cargando la pestaña fiscal:',
        error
      );

      container.innerHTML =
        '<p style="color:var(--neg-red); padding:20px;">' +
        'Error al cargar tabs/tab3.html. Revisa la ruta.' +
        '</p>';

      return;
    }
  }

  await cargarInformeFiscal();
}


async function cargarInformeFiscal() {

  const tbody =
    document.getElementById(
      'tbl-fiscal-body'
    );

  const selAnio =
    document.getElementById(
      'sel-fiscal-anio'
    );

  if (!tbody || !selAnio) {
    return;
  }

  const anio =
    parseInt(
      selAnio.value,
      10
    );

  const todas =
    await DB.getPositions();

  const cerradas =
    todas.filter(p => {

      if (
        p.estado !== 'CERRADA' ||
        !p.closed_at
      ) {
        return false;
      }

      return (
        new Date(
          p.closed_at
        ).getFullYear() === anio
      );
    });

  ultimoInformeFiscal = [];

  for (
    const p of cerradas
  ) {

    const tcEntrada =
      p.tipo_cambio_entrada ||
      await obtenerTipoCambioEURUSD(
        p.created_at
      );

    const tcCierre =
      p.tipo_cambio_cierre ||
      await obtenerTipoCambioEURUSD(
        p.closed_at
      );

    const factor =
      p.tipo === 'Short'
        ? -1
        : 1;

    const entryEur =
      Number(p.entry) *
      (tcEntrada || 1);

    const closeEur =
      Number(p.close_price) *
      (tcCierre || 1);

    const importe =
      (
        closeEur -
        entryEur
      ) *
      Number(p.cantidad) *
      factor;

    ultimoInformeFiscal.push({
      ...p,
      importe,
      entryEur,
      closeEur,
      sinTipoCambio:
        !tcEntrada ||
        !tcCierre
    });
  }

  tbody.innerHTML = '';

  if (
    ultimoInformeFiscal.length === 0
  ) {

    tbody.innerHTML =
      '<tr>' +
      '<td colspan="9" style="text-align:center; color:#787b86;">' +
      'No hay operaciones cerradas en este año.' +
      '</td>' +
      '</tr>';

  } else {

    ultimoInformeFiscal.forEach(
      op => {

        const fechaCierre =
          op.closed_at
            ? new Date(
                op.closed_at
              ).toLocaleDateString()
            : '-';

        const colorClase =
          op.importe >= 0
            ? 'text-pos'
            : 'text-neg';

        tbody.innerHTML += `

          <tr>

            <td>
              ${fechaCierre}
            </td>

            <td>
              <b>${op.ticker}</b>
            </td>

            <td>
              ${op.tipo}
            </td>

            <td>
              ${op.cantidad}
            </td>

            <td>
              $${Number(op.entry).toFixed(2)}
              <span
                style="
                  color:#787b86;
                  font-size:10px;
                "
              >
                (${op.entryEur.toFixed(2)} €)
              </span>
            </td>

            <td>
              $${Number(op.close_price).toFixed(2)}
              <span
                style="
                  color:#787b86;
                  font-size:10px;
                "
              >
                (${op.closeEur.toFixed(2)} €)
              </span>
            </td>

            <td>
              ${
                op.resultado === 'GANADORA'
                  ? '✅ Ganadora'
                  : '❌ Perdedora'
              }
            </td>

            <td class="${colorClase}">

              ${
                op.importe >= 0
                  ? '+'
                  : ''
              }${op.importe.toFixed(2)} €

              <span
                style="
                  color:#787b86;
                  font-size:10px;
                "
              >
                (${
                  (
                    op.close_price -
                    op.entry
                  ) *
                  op.cantidad *
                  (
                    op.tipo === 'Short'
                      ? -1
                      : 1
                  )
                .toFixed(2)})
              </span>

              ${
                op.sinTipoCambio
                  ? ' ⚠️'
                  : ''
              }

            </td>

            <td
              style="
                display:flex;
                gap:4px;
              "
            >

              <button
                class="btn-secondary"
                style="
                  padding:4px 8px;
                  font-size:11px;
                "
                onclick="
                  editarOperacionFiscal(
                    ${op.id}
                  )
                "
              >
                Editar
              </button>

              <button
                style="
                  background:var(--neg-red);
                  color:#fff;
                  border:none;
                  padding:4px 8px;
                  border-radius:3px;
                  cursor:pointer;
                  font-size:11px;
                "
                onclick="
                  eliminarOperacionFiscal(
                    ${op.id}
                  )
                "
              >
                Eliminar
              </button>

            </td>

          </tr>
        `;
      }
    );
  }

  const ganancias =
    ultimoInformeFiscal
      .filter(o => o.importe > 0)
      .reduce(
        (s, o) =>
          s + o.importe,
        0
      );

  const perdidas =
    ultimoInformeFiscal
      .filter(o => o.importe < 0)
      .reduce(
        (s, o) =>
          s + o.importe,
        0
      );

  const neto =
    ganancias +
    perdidas;

  document.getElementById(
    'fis-ganancias'
  ).innerText =
    `${ganancias.toFixed(2)} €`;

  document.getElementById(
    'fis-perdidas'
  ).innerText =
    `${perdidas.toFixed(2)} €`;

  const netoEl =
    document.getElementById(
      'fis-neto'
    );

  netoEl.innerText =
    `${neto.toFixed(2)} €`;

  netoEl.className =
    `val ${
      neto >= 0
        ? 'text-pos'
        : 'text-neg'
    }`;

  document.getElementById(
    'fis-num'
  ).innerText =
    ultimoInformeFiscal.length;
}


async function editarOperacionFiscal(
  id
) {

  const op =
    ultimoInformeFiscal.find(
      o => o.id === id
    );

  if (!op) return;

  const nuevoEntry =
    prompt(
      'Precio de entrada (USD):',
      op.entry
    );

  if (
    nuevoEntry === null
  ) {
    return;
  }

  const nuevoClose =
    prompt(
      'Precio de cierre (USD):',
      op.close_price
    );

  if (
    nuevoClose === null
  ) {
    return;
  }

  const nuevaCantidad =
    prompt(
      'Cantidad:',
      op.cantidad
    );

  if (
    nuevaCantidad === null
  ) {
    return;
  }

  const nuevoTipo =
    prompt(
      'Tipo (Long/Short):',
      op.tipo
    );

  if (
    nuevoTipo === null
  ) {
    return;
  }

  const entry =
    parseFloat(
      String(
        nuevoEntry
      ).replace(',', '.')
    );

  const closePrice =
    parseFloat(
      String(
        nuevoClose
      ).replace(',', '.')
    );

  const cantidad =
    parseFloat(
      String(
        nuevaCantidad
      ).replace(',', '.')
    );

  const tipo =
    nuevoTipo
      .trim()
      .toLowerCase()
      .startsWith('s')
        ? 'Short'
        : 'Long';

  if (
    isNaN(entry) ||
    isNaN(closePrice) ||
    isNaN(cantidad)
  ) {

    alert(
      'Algún valor no es un número válido. No se ha guardado nada.'
    );

    return;
  }

  const esLong =
    tipo !== 'Short';

  const ganadora =
    esLong
      ? closePrice > entry
      : closePrice < entry;

  await DB.updatePosition(
    id,
    {
      entry,
      close_price:
        closePrice,
      cantidad,
      tipo,
      resultado:
        ganadora
          ? 'GANADORA'
          : 'PERDEDORA'
    }
  );

  await cargarInformeFiscal();
}


async function eliminarOperacionFiscal(
  id
) {

  if (
    !confirm(
      '¿Seguro que quieres eliminar esta operación del historial? No se puede deshacer.'
    )
  ) {
    return;
  }

  await DB.deletePosition(id);

  await cargarInformeFiscal();
}


function descargarPDFFiscal() {

  if (
    ultimoInformeFiscal.length === 0
  ) {

    alert(
      'No hay operaciones para exportar en este año.'
    );

    return;
  }

  if (
    typeof window.jspdf === 'undefined'
  ) {

    alert(
      'No se pudo cargar la librería de PDF. Revisa tu conexión e inténtalo de nuevo.'
    );

    return;
  }

  const { jsPDF } =
    window.jspdf;

  const doc =
    new jsPDF();

  const selAnio =
    document.getElementById(
      'sel-fiscal-anio'
    );

  const anio =
    selAnio?.value ||
    new Date().getFullYear();

  const ganancias =
    ultimoInformeFiscal
      .filter(o => o.importe > 0)
      .reduce(
        (s, o) =>
          s + o.importe,
        0
      );

  const perdidas =
    ultimoInformeFiscal
      .filter(o => o.importe < 0)
      .reduce(
        (s, o) =>
          s + o.importe,
        0
      );

  const neto =
    ganancias +
    perdidas;

  doc.setFontSize(16);

  doc.text(
    `Informe de operaciones cerradas - ${anio}`,
    14,
    18
  );

  doc.setFontSize(9);
  doc.setTextColor(120);

  doc.text(
    'Documento generado a partir de las operaciones registradas en el dashboard.\n' +
    'No sustituye el asesoramiento de un gestor o asesor fiscal para presentar la declaración.',
    14,
    26
  );

  doc.autoTable({

    startY: 38,

    head: [[
      'Fecha cierre',
      'Ticker',
      'Tipo',
      'Cantidad',
      'Entrada',
      'Cierre',
      'Resultado',
      'Importe (EUR)'
    ]],

    body:
      ultimoInformeFiscal.map(
        op => [

          op.closed_at
            ? new Date(
                op.closed_at
              ).toLocaleDateString()
            : '-',

          op.ticker,

          op.tipo,

          op.cantidad,

          `$${Number(op.entry).toFixed(2)} (${op.entryEur.toFixed(2)}€)`,

          `$${Number(op.close_price).toFixed(2)} (${op.closeEur.toFixed(2)}€)`,

          op.resultado === 'GANADORA'
            ? 'Ganadora'
            : 'Perdedora',

          `${
            op.importe >= 0
              ? '+'
              : ''
          }${op.importe.toFixed(2)} €${
            op.sinTipoCambio
              ? ' (!)'
              : ''
          }`
        ]
      ),

    styles: {
      fontSize: 8
    },

    headStyles: {
      fillColor: [
        41,
        98,
        255
      ]
    }
  });

  const finalY =
    doc.lastAutoTable.finalY +
    10;

  doc.setFontSize(11);
  doc.setTextColor(0);

  doc.text(
    `Ganancias totales: ${ganancias.toFixed(2)} €`,
    14,
    finalY
  );

  doc.text(
    `Pérdidas totales: ${perdidas.toFixed(2)} €`,
    14,
    finalY + 7
  );

  doc.setFont(
    undefined,
    'bold'
  );

  doc.text(
    `Resultado neto: ${neto.toFixed(2)} €`,
    14,
    finalY + 14
  );

  doc.save(
    `operaciones_fiscal_${anio}.pdf`
  );
}


// ============================================================
// AUTENTICACIÓN
// ============================================================

async function obtenerTokenSesion() {

  const { data } =
    await supabaseClient.auth.getSession();

  return (
    data?.session?.access_token ||
    SUPABASE_KEY
  );
}


function mostrarApp() {

  document.getElementById(
    'login-screen'
  ).style.display =
    'none';

  document.getElementById(
    'app-content'
  ).style.display =
    'block';

  cargarPestanaScanner();
}


async function iniciarSesion() {

  const email =
    document.getElementById(
      'login-email'
    )?.value || '';

  const password =
    document.getElementById(
      'login-password'
    )?.value || '';

  const errorEl =
    document.getElementById(
      'login-error'
    );

  if (errorEl) {
    errorEl.style.display =
      'none';
  }

  const { error } =
    await supabaseClient.auth
      .signInWithPassword({
        email,
        password
      });

  if (error) {

    if (errorEl) {

      errorEl.textContent =
        'Email o contraseña incorrectos.';

      errorEl.style.display =
        'block';
    }

    return;
  }

  mostrarApp();
}


async function cerrarSesion() {

  await supabaseClient.auth.signOut();

  document.getElementById(
    'app-content'
  ).style.display =
    'none';

  document.getElementById(
    'login-screen'
  ).style.display =
    'flex';

  document.getElementById(
    'login-email'
  ).value = '';

  document.getElementById(
    'login-password'
  ).value = '';
}


// ============================================================
// 9. DIVERGENCIAS MACD
// ============================================================

let divergenciasTabCargada = false;


async function cargarPestanaDivergencias() {

  const container =
    document.getElementById(
      'tab-divergencias'
    );

  if (!container) return;

  if (!divergenciasTabCargada) {

    try {

      const response =
        await fetch(
          'tabs/tab4.html'
        );

      if (!response.ok) {

        throw new Error(
          'No se pudo cargar tabs/tab4.html'
        );
      }

      container.innerHTML =
        await response.text();

      divergenciasTabCargada =
        true;

    } catch (error) {

      console.error(
        'Error cargando la pestaña de divergencias:',
        error
      );

      container.innerHTML =
        '<p style="color:var(--neg-red); padding:20px;">' +
        'Error al cargar tabs/tab4.html. Revisa la ruta.' +
        '</p>';

      return;
    }
  }

  await cargarDivergencias();
}


async function cargarDivergencias() {

  const tbody =
    document.getElementById(
      'tbl-divergencias-body'
    );

  if (!tbody) return;

  tbody.innerHTML =
    '<tr>' +
    '<td colspan="5" style="text-align:center; color:#787b86;">' +
    'Cargando...' +
    '</td>' +
    '</tr>';

  const divergencias =
    await DB.getDivergencias();

  if (
    divergencias.length === 0
  ) {

    tbody.innerHTML =
      '<tr>' +
      '<td colspan="5" style="text-align:center; color:#787b86;">' +
      'No hay divergencias detectadas todavía. Se calculan una vez al día.' +
      '</td>' +
      '</tr>';

    return;
  }

  tbody.innerHTML = '';

  divergencias.forEach(
    d => {

      const esAlcista =
        d.tipo === 'ALCISTA';

      const fecha =
        d.detectado_en
          ? new Date(
              d.detectado_en
            ).toLocaleDateString()
          : '-';

      const tr =
        document.createElement('tr');

      tr.innerHTML = `

        <td>
          <b>${d.ticker}</b>
        </td>

        <td class="${
          esAlcista
            ? 'text-pos'
            : 'text-neg'
        }">
          ${
            esAlcista
              ? '📈 Alcista'
              : '📉 Bajista'
          }
        </td>

        <td>
          $${Number(d.precio).toFixed(2)}
        </td>

        <td>
          ${fecha}
        </td>

        <td>

          <button
            class="star-btn"
            title="Abrir en TradingView"
            onclick="
              window.open(
                'https://es.tradingview.com/chart/ZdAlHYYW/?symbol=' +
                '${d.ticker}',
                '_blank'
              )
            "
          >
            🔗
          </button>

        </td>
      `;

      tbody.appendChild(tr);
    }
  );
}


// ============================================================
// INICIALIZACIÓN
// ============================================================

window.addEventListener(
  'DOMContentLoaded',
  async () => {

    const { data } =
      await supabaseClient.auth.getSession();

    if (data?.session) {

      mostrarApp();

    } else {

      document.getElementById(
        'login-screen'
      ).style.display =
        'flex';
    }
  }
);

// ============================================================
// FORMATEADORES ANTIGUOS
// ============================================================
//
// Se mantienen por compatibilidad con cualquier otra parte del
// proyecto que pudiera utilizarlos.
//

function formatearDivergencia(macd, rsi) {

  if (!macd && !rsi) {
    return '<span style="color:#787b86;">—</span>';
  }

  const partes = [];

  if (macd === 'ALCISTA') {
    partes.push(
      '<span class="text-pos" title="Divergencia alcista en MACD">' +
      '🔼MACD</span>'
    );
  }

  if (macd === 'BAJISTA') {
    partes.push(
      '<span class="text-neg" title="Divergencia bajista en MACD">' +
      '🔽MACD</span>'
    );
  }

  if (rsi === 'ALCISTA') {
    partes.push(
      '<span class="text-pos" title="Divergencia alcista en RSI">' +
      '🔼RSI</span>'
    );
  }

  if (rsi === 'BAJISTA') {
    partes.push(
      '<span class="text-neg" title="Divergencia bajista en RSI">' +
      '🔽RSI</span>'
    );
  }

  return partes.join(' ');
}


function formatearVolumen(v) {

  if (!v) return '—';

  if (v >= 1_000_000) {
    return (v / 1_000_000).toFixed(1) + 'M';
  }

  if (v >= 1_000) {
    return (v / 1_000).toFixed(0) + 'K';
  }

  return String(v);
}


// ============================================================
// ORDENACIÓN DEL SCANNER
// ============================================================

let ordenScanner = {
  columna: null,
  direccion: 'desc'
};


function ordenarScanner(columna) {

  const columnasValidas = [
    'cambio',
    'analistas',
    'objetivo'
  ];

  if (!columnasValidas.includes(columna)) {
    return;
  }

  if (ordenScanner.columna === columna) {

    ordenScanner.direccion =
      ordenScanner.direccion === 'desc'
        ? 'asc'
        : 'desc';

  } else {

    ordenScanner.columna = columna;
    ordenScanner.direccion = 'desc';
  }

  const mapaCampos = {

    cambio:
      'regularMarketChangePercent',

    analistas:
      'num_analistas',

    objetivo:
      'precio_objetivo'
  };

  const campo =
    mapaCampos[columna];

  const factor =
    ordenScanner.direccion === 'desc'
      ? -1
      : 1;

  datosActualesMercado =
    [...datosActualesMercado].sort(
      (a, b) => {

        const valorA =
          Number(a?.[campo]) || 0;

        const valorB =
          Number(b?.[campo]) || 0;

        return factor * (valorA - valorB);
      }
    );

  // Limpiamos todos los iconos.
  const iconos = [
    'orden-cambio-icono',
    'orden-analistas-icono',
    'orden-objetivo-icono'
  ];

  iconos.forEach(id => {

    const elemento =
      document.getElementById(id);

    if (elemento) {
      elemento.innerText = '';
    }
  });

  // Activamos solamente el icono correspondiente.
  const iconoActivo =
    document.getElementById(
      `orden-${columna}-icono`
    );

  if (iconoActivo) {

    iconoActivo.innerText =
      ordenScanner.direccion === 'desc'
        ? '▼'
        : '▲';
  }

  renderizarFilasActivos(
    datosActualesMercado
  );
}


// ============================================================
// RENDER DEL SCANNER
// ============================================================

function renderizarFilasActivos(quotes) {

  const tbody =
    document.getElementById(
      'tbl-activos-body'
    );

  if (!tbody) return;

  const soloBroker =
    document
      .getElementById('chk-solo-broker')
      ?.checked;

  const lista =
    soloBroker

      ? quotes.filter(q =>
          tickersBrokerSet.has(
            String(q.symbol || '').toUpperCase()
          )
        )

      : quotes;

  tbody.innerHTML = '';

  if (lista.length === 0) {

    const msg =
      soloBroker
        ? 'Ninguno de estos activos está marcado como de tu broker todavía'
        : 'Sin datos disponibles';

    tbody.innerHTML =
      `<tr>
        <td colspan="5"
            style="text-align:center; color:#787b86;">
          ${msg}
        </td>
      </tr>`;

    return;
  }

  lista.forEach((item, index) => {

    const symbol =
      String(item.symbol || '').toUpperCase();

    const change =
      Number(
        item.regularMarketChangePercent
      ) || 0;

    const numAnalistas =
      Number(
        item.num_analistas
      ) || 0;

    const precioObjetivo =
      Number(
        item.precio_objetivo
      ) || 0;

    const enBroker =
      tickersBrokerSet.has(symbol);

    const tr =
      document.createElement('tr');

    if (
      symbol === activoSeleccionado ||
      index === 0
    ) {
      tr.classList.add('active-row');
    }

    const colorClase =
      change >= 0
        ? 'text-pos'
        : 'text-neg';

    const signo =
      change >= 0
        ? '+'
        : '';

    const analistasTexto =
      numAnalistas > 0
        ? numAnalistas
        : '—';

    const objetivoTexto =
      precioObjetivo > 0
        ? `$${precioObjetivo.toFixed(2)}`
        : '—';

    tr.innerHTML = `

      <td>
        <button
          class="star-btn"
          title="${
            enBroker
              ? 'Quitar de mi broker'
              : 'Marcar como disponible en mi broker'
          }"
          onclick="
            event.stopPropagation();
            toggleBrokerTicker('${symbol}')
          "
        >
          ${enBroker ? '✅' : '➕'}
        </button>
      </td>

      <td style="white-space:nowrap;">
        <b>${symbol}</b>
        <button
          class="star-btn"
          title="Abrir ${symbol} en TradingView"
          aria-label="Abrir ${symbol} en TradingView"
          style="margin-left:5px;"
          onclick="event.stopPropagation(); abrirTradingViewTicker('${symbol}')"
        >
          🔗
        </button>
      </td>

      <td class="${colorClase}">
        ${signo}${change.toFixed(2)}%
      </td>

      <td>
        ${analistasTexto}
      </td>

      <td>
        ${objetivoTexto}
      </td>
    `;

    tr.onclick = () =>
      seleccionarFilaActivo(item, tr);

    tbody.appendChild(tr);
  });

  // Seleccionamos automáticamente el primer activo.
  if (
    !soloBroker &&
    quotes.length > 0
  ) {
    seleccionarFilaActivo(
      quotes[0]
    );
  }
}


// ============================================================
// SELECCIÓN DE ACTIVO
// ============================================================

function seleccionarFilaActivo(item, filaTr) {

  activoSeleccionado =
    item.symbol;

  document
    .querySelectorAll(
      '#tbl-activos-body tr'
    )
    .forEach(r =>
      r.classList.remove('active-row')
    );

  if (filaTr) {
    filaTr.classList.add(
      'active-row'
    );
  }

  const price =
    Number(
      item.regularMarketPrice
    ) || 0;

  const change =
    Number(
      item.regularMarketChangePercent
    ) || 0;

  // AHORA ES EL OBJETIVO REAL DE ANALISTAS.
  // Ya no utilizamos price * 1.15.
  const precioObjetivo =
    Number(
      item.precio_objetivo
    ) || 0;

  const tickerEl =
    document.getElementById(
      'mb-ticker'
    );

  if (tickerEl) {
    tickerEl.innerText =
      item.symbol;
  }

  const precioEl =
    document.getElementById(
      'mb-precio'
    );

  if (precioEl) {

    precioEl.innerText =
      price > 0
        ? `$${price.toFixed(2)}`
        : '—';
  }

  const mbUpside =
    document.getElementById(
      'mb-upside'
    );

  if (mbUpside) {

    mbUpside.innerText =
      `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;

    mbUpside.className =
      `val ${
        change >= 0
          ? 'text-pos'
          : 'text-neg'
      }`;
  }

  const targetEl =
    document.getElementById(
      'mb-target'
    );

  if (targetEl) {

    targetEl.innerText =
      precioObjetivo > 0
        ? `$${precioObjetivo.toFixed(2)}`
        : '—';
  }

  renderGraficoTV(
    item.symbol,
    timeframeSeleccionado
  );
}


// ============================================================
// TRADINGVIEW - SCANNER
// ============================================================

function renderGraficoTV(symbol, interval) {

  const container =
    document.getElementById(
      'tv_chart_container'
    );

  if (!container) return;

  container.innerHTML = '';

  if (
    typeof TradingView !== 'undefined'
  ) {

    new TradingView.widget(
      opcionesGraficoCompleto(
        symbol,
        interval,
        'tv_chart_container',
        ESTUDIOS_MME
      )
    );
  }
}


function cambiarTimeframe(tf) {

  timeframeSeleccionado = tf;

  renderGraficoTV(
    activoSeleccionado,
    timeframeSeleccionado
  );
}


// ============================================================
// TICKERS DE TU BROKER
// ============================================================

let tickersBrokerSet = new Set();


async function cargarTickersBroker() {

  const lista =
    await DB.getBrokerTickers();

  tickersBrokerSet =
    new Set(
      lista.map(
        t => t.toUpperCase()
      )
    );
}


async function toggleBrokerTicker(ticker) {

  const t =
    ticker.toUpperCase();

  try {

    if (tickersBrokerSet.has(t)) {

      await DB.removeBrokerTicker(t);
      tickersBrokerSet.delete(t);

    } else {

      await DB.addBrokerTicker(t);
      tickersBrokerSet.add(t);
    }

  } catch (error) {

    alert(
      '❌ No se pudo actualizar el marcado del broker.'
    );

    return;
  }

  // Redibuja la vista actual
  // (búsqueda o listado normal).
  const textoBusqueda =
    document
      .getElementById(
        'inp-buscar-universo'
      )
      ?.value || '';

  if (textoBusqueda.trim()) {

    buscarEnUniverso(
      textoBusqueda
    );

  } else if (
    datosActualesMercado.length > 0
  ) {

    renderizarFilasActivos(
      datosActualesMercado
    );
  }
}


function onCambioFiltroBroker() {

  const textoBusqueda =
    document
      .getElementById(
        'inp-buscar-universo'
      )
      ?.value || '';

  if (textoBusqueda.trim()) {

    buscarEnUniverso(
      textoBusqueda
    );

  } else {

    renderizarFilasActivos(
      datosActualesMercado
    );
  }
}


// ============================================================
// UNIVERSO COMPLETO
// ============================================================

let universoCompleto = null;
let universoCargando = null;


async function obtenerUniverso() {

  if (universoCompleto) {
    return universoCompleto;
  }

  if (universoCargando) {
    return universoCargando;
  }

  universoCargando = (async () => {

    try {

      const url =
        `${SUPABASE_URL}/functions/v1/market-screener?type=universo`;

      const res =
        await fetch(url, {
          headers: {
            'Authorization':
              `Bearer ${await obtenerTokenSesion()}`
          }
        });

      if (!res.ok) {
        return [];
      }

      const data =
        await res.json();

      universoCompleto =
        Array.isArray(data)
          ? data
          : [];

      return universoCompleto;

    } catch (error) {

      console.error(
        'Error al cargar el universo de tickers:',
        error
      );

      return [];
    }

  })();

  return universoCargando;
}


let debounceBusquedaUniverso = null;


function buscarEnUniverso(query) {

  clearTimeout(
    debounceBusquedaUniverso
  );

  debounceBusquedaUniverso =
    setTimeout(
      () => ejecutarBusquedaUniverso(query),
      350
    );
}


async function ejecutarBusquedaUniverso(query) {

  const tbody =
    document.getElementById(
      'tbl-activos-body'
    );

  if (!tbody) return;

  const texto =
    query.trim().toLowerCase();

  if (!texto) {

    if (
      datosActualesMercado.length > 0
    ) {

      renderizarFilasActivos(
        datosActualesMercado
      );

    } else {

      cargarListaMercadoReal();
    }

    return;
  }

  tbody.innerHTML =
    '<tr>' +
    '<td colspan="5" style="text-align:center; color:#787b86;">' +
    'Buscando...' +
    '</td>' +
    '</tr>';

  const universo =
    await obtenerUniverso();

  const soloBroker =
    document
      .getElementById(
        'chk-solo-broker'
      )
      ?.checked;

  let coincidencias =
    universo.filter(it => {

      const symbol =
        String(it.symbol || '')
          .toLowerCase();

      const name =
        String(it.name || '')
          .toLowerCase();

      return (
        symbol.includes(texto) ||
        name.includes(texto)
      );
    });

  if (soloBroker) {

    coincidencias =
      coincidencias.filter(
        it =>
          tickersBrokerSet.has(
            String(it.symbol || '')
              .toUpperCase()
          )
      );
  }

  coincidencias =
    coincidencias.slice(0, 50);

  tbody.innerHTML = '';

  if (coincidencias.length === 0) {

    const msg =
      soloBroker
        ? 'Sin resultados marcados como tu broker para esta búsqueda'
        : 'Sin resultados';

    tbody.innerHTML =
      `<tr>
        <td colspan="5"
            style="text-align:center; color:#787b86;">
          ${msg}
        </td>
      </tr>`;

    return;
  }

  coincidencias.forEach(item => {

    const symbol =
      String(item.symbol || '')
        .toUpperCase();

    const enBroker =
      tickersBrokerSet.has(symbol);

    const tr =
      document.createElement('tr');

    // IMPORTANTE:
    // La búsqueda mantiene las mismas 5 columnas:
    //
    // ⭐ | Ticker | Cambio | Analistas | P. Objetivo
    //
    // El universo solamente contiene identificación del activo,
    // por lo que los datos que no tengamos se muestran como —.

    tr.innerHTML = `

      <td>
        <button
          class="star-btn"
          title="${
            enBroker
              ? 'Quitar de mi broker'
              : 'Marcar como disponible en mi broker'
          }"
          onclick="
            event.stopPropagation();
            toggleBrokerTicker('${symbol}')
          "
        >
          ${enBroker ? '✅' : '➕'}
        </button>
      </td>

      <td style="white-space:nowrap;">
        <b>${symbol}</b>
        <button
          class="star-btn"
          title="Abrir ${symbol} en TradingView"
          aria-label="Abrir ${symbol} en TradingView"
          style="margin-left:5px;"
          onclick="event.stopPropagation(); abrirTradingViewTicker('${symbol}')"
        >
          🔗
        </button>
      </td>

      <td style="color:#787b86;">
        —
      </td>

      <td style="color:#787b86;">
        —
      </td>

      <td style="color:#787b86;">
        —
      </td>
    `;

    tr.onclick = () =>
      seleccionarActivoUniverso(
        item,
        tr
      );

    tbody.appendChild(tr);
  });
}


function seleccionarActivoUniverso(
  item,
  filaTr
) {

  activoSeleccionado =
    item.symbol;

  document
    .querySelectorAll(
      '#tbl-activos-body tr'
    )
    .forEach(r =>
      r.classList.remove(
        'active-row'
      )
    );

  if (filaTr) {
    filaTr.classList.add(
      'active-row'
    );
  }

  const tickerEl =
    document.getElementById(
      'mb-ticker'
    );

  if (tickerEl) {
    tickerEl.innerText =
      item.symbol;
  }

  const precioEl =
    document.getElementById(
      'mb-precio'
    );

  if (precioEl) {
    precioEl.innerText = '—';
  }

  const mbUpside =
    document.getElementById(
      'mb-upside'
    );

  if (mbUpside) {

    mbUpside.innerText =
      '—';

    mbUpside.className =
      'val';
  }

  const targetEl =
    document.getElementById(
      'mb-target'
    );

  if (targetEl) {
    targetEl.innerText = '—';
  }

  renderGraficoTV(
    item.symbol,
    timeframeSeleccionado
  );
}


// ============================================================
// 5. NAVEGACIÓN Y CÁLCULO DE RIESGO
// ============================================================

function cambiarPestana(
  tabId,
  btn
) {

  document
    .querySelectorAll('.tab-content')
    .forEach(tc =>
      tc.classList.remove('active')
    );

  document
    .querySelectorAll('.tab-btn')
    .forEach(tb =>
      tb.classList.remove('active')
    );

  const targetTab =
    document.getElementById(tabId);

  if (targetTab) {
    targetTab.classList.add('active');
  }

  if (btn) {
    btn.classList.add('active');
  }

  if (tabId === 'tab-scanner') {

    renderGraficoTV(
      activoSeleccionado,
      timeframeSeleccionado
    );

  } else if (
    tabId === 'tab-seguimiento'
  ) {

    cargarPestanaSeguimiento();

  } else if (
    tabId === 'tab-portafolio'
  ) {

    renderizarPortafolio();

  } else if (
    tabId === 'tab-fiscal'
  ) {

    cargarPestanaFiscal();

  } else if (
    tabId === 'tab-divergencias'
  ) {

    cargarPestanaDivergencias();

  }  else if (
    tabId === 'tab-intradia'
  ) {

    cargarPestanaIntradia();

  } else if (
    tabId === 'tab-patrimonio'
  ) {

    cargarPestanaPatrimonio();
    }
    
}


function recalcularRisk() {

  const pe =
    parseFloat(
      document.getElementById('inp-pe')?.value
    ) || 0;

  const sl =
    parseFloat(
      document.getElementById('inp-sl')?.value
    ) || 0;

  const tp =
    parseFloat(
      document.getElementById('inp-tp')?.value
    ) || 0;

  if (
    pe > 0 &&
    sl > 0 &&
    tp > 0
  ) {

    const riesgo =
      Math.abs(pe - sl);

    const beneficio =
      Math.abs(tp - pe);

    if (riesgo === 0) return;

    const rr =
      (beneficio / riesgo).toFixed(2);

    const txtRr =
      document.getElementById('txt-rr');

    const mbRr =
      document.getElementById('mb-rr');

    if (txtRr) {

      txtRr.innerText =
        `1:${rr}`;

      txtRr.style.color =
        rr >= 2
          ? 'var(--pos-green)'
          : 'var(--neg-red)';
    }

    if (mbRr) {
      mbRr.innerText =
        `1:${rr}`;
    }
  }
}


// ============================================================
// HELPER: COTIZACIONES
// ============================================================

async function obtenerCotizaciones(
  tickersArray
) {

  const cotizaciones = {};

  if (
    !tickersArray ||
    tickersArray.length === 0
  ) {
    return cotizaciones;
  }

  try {

    const tickers =
      [...new Set(tickersArray)]
        .join(',');

    const url =
      `${SUPABASE_URL}/functions/v1/market-screener?type=quote&symbols=${encodeURIComponent(tickers)}`;

    const res =
      await fetch(url, {
        headers: {
          'Authorization':
            `Bearer ${await obtenerTokenSesion()}`
        }
      });

    if (res.ok) {

      const quotes =
        await res.json();

      quotes.forEach(q => {

        cotizaciones[q.symbol] =
          q;
      });

      if (quotes.length === 0) {

        console.warn(
          'obtenerCotizaciones: la función respondió OK pero sin datos para',
          tickers
        );
      }

    } else {

      const detalle =
        await res.json()
          .catch(() => ({}));

      console.error(
        `obtenerCotizaciones: la función respondió ${res.status}`,
        detalle
      );
    }

  } catch (error) {

    console.error(
      'Error al obtener cotizaciones:',
      error
    );
  }

  return cotizaciones;
}


// ============================================================
// TIPO DE CAMBIO EUR/USD
// ============================================================

const cacheTipoCambio = {};


async function obtenerTipoCambioEURUSD(
  fechaISO
) {

  const fecha =
    (fechaISO ||
      new Date().toISOString())
      .slice(0, 10);

  if (
    cacheTipoCambio[fecha]
  ) {
    return cacheTipoCambio[fecha];
  }

  try {

    const res =
      await fetch(
        `https://api.frankfurter.dev/v1/${fecha}?from=USD&to=EUR`
      );

    if (!res.ok) return null;

    const data =
      await res.json();

    const rate =
      data?.rates?.EUR;

    if (rate) {

      cacheTipoCambio[fecha] =
        rate;

      return rate;
    }

    return null;

  } catch (error) {

    console.error(
      'Error al obtener el tipo de cambio EUR/USD:',
      error
    );

    return null;
  }
}


// ============================================================
// 6. PORTAFOLIO
// ============================================================

let activoPortafolioSeleccionado = null;


async function guardarEnPortafolio() {

  if (!activoSeguimientoSeleccionado) {

    alert(
      'Selecciona primero un activo de tu Lista de Seguimiento.'
    );

    return;
  }

  const cot =
    ultimasCotizacionesSeguimiento[
      activoSeguimientoSeleccionado
    ] || {};

  const tipoCambioEntrada =
    await obtenerTipoCambioEURUSD(
      new Date().toISOString()
    );

  const posicion = {

    ticker:
      activoSeguimientoSeleccionado,

    entry:
      parseFloat(
        document.getElementById('inp-pe')?.value
      ) || 0,

    sl:
      parseFloat(
        document.getElementById('inp-sl')?.value
      ) || 0,

    tp:
      parseFloat(
        document.getElementById('inp-tp')?.value
      ) || 0,

    tipo:
      document.getElementById('op-tipo')?.value ||
      "Long",

    cantidad:
      parseFloat(
        document.getElementById('inp-cantidad')?.value
      ) || 1,

    precioCreacion:
      cot.regularMarketPrice ||
      parseFloat(
        document.getElementById('inp-pe')?.value
      ) ||
      0,

    tipoCambioEntrada
  };

  try {

    await DB.addPosition(
      posicion
    );

    alert(
      `✅ ${activoSeguimientoSeleccionado} guardado en tu portafolio.`
    );

    await renderizarPortafolio();

  } catch (error) {

    alert(
      '❌ No se pudo guardar en Supabase. Revisa la consola del navegador.'
    );
  }
}


// Alta manual de una operación directamente desde Mi Portafolio
async function agregarOperacionManual() {

  const ticker =
    (
      document.getElementById(
        'man-ticker'
      )?.value || ''
    )
      .trim()
      .toUpperCase();

  const tipo =
    document.getElementById(
      'man-tipo'
    )?.value ||
    'Long';

  const cantidad =
    parseFloat(
      document.getElementById(
        'man-cantidad'
      )?.value
    ) || 1;

  const entry =
    parseFloat(
      document.getElementById(
        'man-entry'
      )?.value
    ) || 0;

  const sl =
    parseFloat(
      document.getElementById(
        'man-sl'
      )?.value
    ) || 0;

  const tp =
    parseFloat(
      document.getElementById(
        'man-tp'
      )?.value
    ) || 0;

  if (
    !ticker ||
    entry <= 0
  ) {

    alert(
      'Introduce al menos un ticker y un precio de entrada.'
    );

    return;
  }

  let precioActual =
    entry;

  const cotizaciones =
    await obtenerCotizaciones([
      ticker
    ]);

  if (
    cotizaciones[ticker]
      ?.regularMarketPrice
  ) {

    precioActual =
      cotizaciones[ticker]
        .regularMarketPrice;
  }

  const tipoCambioEntrada =
    await obtenerTipoCambioEURUSD(
      new Date().toISOString()
    );

  try {

    await DB.addPosition({
      ticker,
      tipo,
      entry,
      sl,
      tp,
      cantidad,
      precioCreacion:
        precioActual,
      tipoCambioEntrada
    });

    alert(
      `✅ Operación de ${ticker} añadida manualmente.`
    );

    await renderizarPortafolio();

  } catch (error) {

    alert(
      '❌ No se pudo guardar la operación.'
    );
  }
}


// Comprueba el precio actual de cada operación abierta
async function verificarEstadoOperaciones() {

  const posiciones =
    await DB.getPositions();

  const abiertas =
    posiciones.filter(
      p => p.estado !== 'CERRADA'
    );

  if (abiertas.length === 0) {
    return;
  }

  const cotizaciones =
    await obtenerCotizaciones(
      abiertas.map(
        p => p.ticker
      )
    );

  for (const pos of abiertas) {

    const cot =
      cotizaciones[pos.ticker];

    if (
      !cot ||
      !cot.regularMarketPrice
    ) {
      continue;
    }

    const precioActual =
      cot.regularMarketPrice;

    let nuevoEstado =
      pos.estado;

    let nuevoResultado =
      pos.resultado;

    let closePrice =
      null;

    if (
      nuevoEstado === 'PENDIENTE'
    ) {

      const precioBase =
        Number(pos.precio_creacion) ||
        Number(pos.entry);

      const entry =
        Number(pos.entry);

      const tocoEntrada =
        precioBase === entry ||
        (
          precioBase < entry
            ? precioActual >= entry
            : precioActual <= entry
        );

      if (tocoEntrada) {
        nuevoEstado = 'ACTIVA';
      }
    }

    if (
      nuevoEstado === 'ACTIVA'
    ) {

      const esLong =
        pos.tipo !== 'Short';

      if (esLong) {

        if (
          precioActual >= Number(pos.tp)
        ) {

          nuevoEstado =
            'CERRADA';

          nuevoResultado =
            'GANADORA';

          closePrice =
            precioActual;

        } else if (
          precioActual <= Number(pos.sl)
        ) {

          nuevoEstado =
            'CERRADA';

          nuevoResultado =
            'PERDEDORA';

          closePrice =
            precioActual;
        }

      } else {

        if (
          precioActual <= Number(pos.tp)
        ) {

          nuevoEstado =
            'CERRADA';

          nuevoResultado =
            'GANADORA';

          closePrice =
            precioActual;

        } else if (
          precioActual >= Number(pos.sl)
        ) {

          nuevoEstado =
            'CERRADA';

          nuevoResultado =
            'PERDEDORA';

          closePrice =
            precioActual;
        }
      }
    }

    if (
      nuevoEstado !== pos.estado
    ) {

      const fechaCierre =
        new Date().toISOString();

      const tipoCambioCierre =
        nuevoEstado === 'CERRADA'
          ? await obtenerTipoCambioEURUSD(
              fechaCierre
            )
          : null;

      await DB.updatePosition(
        pos.id,
        {
          estado: nuevoEstado,
          resultado: nuevoResultado,
          close_price: closePrice,
          closed_at:
            nuevoEstado === 'CERRADA'
              ? fechaCierre
              : null,
          tipo_cambio_cierre:
            tipoCambioCierre
        }
      );
    }
  }
}


function estadoLabel(item) {

  if (
    item.estado === 'PENDIENTE'
  ) {
    return '🕓 Pendiente';
  }

  if (
    item.estado === 'ACTIVA'
  ) {
    return '🟢 Activa';
  }

  if (
    item.estado === 'CERRADA' &&
    item.resultado === 'GANADORA'
  ) {
    return '✅ Ganadora';
  }

  if (
    item.estado === 'CERRADA' &&
    item.resultado === 'PERDEDORA'
  ) {
    return '❌ Perdedora';
  }

  return item.estado || '-';
}


async function renderizarPortafolio() {

  const contenedor =
    document.getElementById(
      'tab-portafolio'
    );

  if (!contenedor) return;

  contenedor.innerHTML =
    '<p style="color:#787b86; padding:20px;">' +
    'Comprobando precios y cargando portafolio...' +
    '</p>';

  await verificarEstadoOperaciones();

  const portafolio =
    await DB.getPositions();

  let html = `

    <div style="
      display:flex;
      flex-direction:column;
      gap:15px;
      height:calc(100vh - 110px);
    ">

      <div
        class="side-card"
        style="flex:0 0 auto;"
      >

        <div style="
          display:flex;
          justify-content:space-between;
          align-items:center;
        ">

          <h4 style="
            margin:0;
            color:#fff;
          ">
            ➕ Añadir operación manual
          </h4>

          <button
            onclick="renderizarPortafolio()"
            style="
              background:none;
              border:none;
              color:#787b86;
              cursor:pointer;
            "
            title="Verificar precios ahora"
          >
            🔄
          </button>

        </div>

        <div
          class="risk-bar"
          style="margin:0;"
        >

          <label>Ticker:</label>

          <input
            type="text"
            id="man-ticker"
            placeholder="AAPL"
            style="text-transform:uppercase;"
          >

          <label>Tipo:</label>

          <select id="man-tipo">
            <option value="Long">📈 Long</option>
            <option value="Short">📉 Short</option>
          </select>

          <label>Cantidad:</label>

          <input
            type="number"
            id="man-cantidad"
            step="1"
            min="1"
            value="1"
          >

          <label>Entrada:</label>

          <input
            type="number"
            id="man-entry"
            step="0.01"
          >

          <label>Stop Loss:</label>

          <input
            type="number"
            id="man-sl"
            step="0.01"
          >

          <label>Take Profit:</label>

          <input
            type="number"
            id="man-tp"
            step="0.01"
          >

          <button
            class="btn-primary"
            onclick="agregarOperacionManual()"
            style="margin-left:auto;"
          >
            ➕ Añadir
          </button>

        </div>

      </div>
  `;

  if (
    portafolio.length === 0
  ) {

    html += `

      <div
        class="side-card"
        style="flex:1;"
      >

        <p style="color:#787b86;">
          No tienes posiciones guardadas aún.
        </p>

      </div>

    </div>
    `;

    contenedor.innerHTML =
      html;

    return;
  }

  const abiertas =
    portafolio.filter(
      p => p.estado !== 'CERRADA'
    );

  const cerradas =
    portafolio.filter(
      p => p.estado === 'CERRADA'
    );

  const totalInvertido =
    abiertas.reduce(
      (s, p) =>
        s +
        (
          Number(p.entry) *
          Number(p.cantidad)
        ),
      0
    );

  const pnlRealizado =
    cerradas.reduce(
      (s, p) => {

        const factor =
          p.tipo === 'Short'
            ? -1
            : 1;

        return (
          s +
          (
            Number(p.close_price) -
            Number(p.entry)
          ) *
          Number(p.cantidad) *
          factor
        );
      },
      0
    );

  html += `

    <div
      class="metrics-bar"
      style="flex:0 0 auto;"
    >

      <div class="m-item">
        <span class="lbl">
          CAPITAL INVERTIDO (ABIERTAS)
        </span>
        <span class="val">
          $${totalInvertido.toFixed(2)}
        </span>
      </div>

      <div class="m-item">
        <span class="lbl">
          P&amp;L REALIZADO (CERRADAS)
        </span>
        <span class="val ${
          pnlRealizado >= 0
            ? 'text-pos'
            : 'text-neg'
        }">
          ${
            pnlRealizado >= 0
              ? '+'
              : ''
          }$${pnlRealizado.toFixed(2)}
        </span>
      </div>

      <div class="m-item">
        <span class="lbl">
          OPERACIONES ABIERTAS
        </span>
        <span class="val">
          ${abiertas.length}
        </span>
      </div>

      <div class="m-item">
        <span class="lbl">
          OPERACIONES CERRADAS
        </span>
        <span class="val">
          ${cerradas.length}
        </span>
      </div>

    </div>

    <div
      class="side-card"
      style="flex:0 1 auto; max-height:40%;"
    >

      <div class="table-scroll">

        <table
          class="mini-table"
          style="min-width:900px;"
        >

          <thead>
            <tr>
              <th>Fecha</th>
              <th>Ticker</th>
              <th>Tipo</th>
              <th>Cantidad</th>
              <th>Entrada</th>
              <th>Total Invertido</th>
              <th>Stop Loss</th>
              <th>Take Profit</th>
              <th>Estado</th>
              <th>Acción</th>
            </tr>
          </thead>

          <tbody id="tbl-portafolio-body">
  `;

  portafolio.forEach(item => {

    const fecha =
      item.created_at
        ? new Date(
            item.created_at
          ).toLocaleDateString()
        : '-';

    const totalInvertidoFila =
      Number(item.entry) *
      Number(item.cantidad);

    const botonCerrar =
      item.estado !== 'CERRADA'

        ? `<button
            class="btn-secondary"
            style="
              padding:4px 8px;
              font-size:11px;
            "
            onclick="
              event.stopPropagation();
              cerrarOperacionManual(
                ${item.id},
                ${item.entry},
                '${item.tipo}'
              )
            "
          >
            Cerrar
          </button>`

        : '';

    const selectorEstado =
      item.estado === 'CERRADA'

        ? estadoLabel(item)

        : `<select
            onclick="event.stopPropagation();"
            onchange="
              event.stopPropagation();
              cambiarEstadoManual(
                ${item.id},
                this.value
              )
            "
            style="
              background:#2a2e39;
              color:#fff;
              border:1px solid #363c4e;
              border-radius:3px;
              padding:2px 4px;
              font-size:11px;
            "
          >

            <option
              value="PENDIENTE"
              ${
                item.estado === 'PENDIENTE'
                  ? 'selected'
                  : ''
              }
            >
              🕓 Pendiente
            </option>

            <option
              value="ACTIVA"
              ${
                item.estado === 'ACTIVA'
                  ? 'selected'
                  : ''
              }
            >
              🟢 Activa
            </option>

          </select>`;

    html += `

      <tr
        data-ticker="${item.ticker}"
        onclick="
          seleccionarOperacionPortafolio(
            '${item.ticker}'
          )
        "
      >

        <td>${fecha}</td>

        <td>
          <b>${item.ticker}</b>
        </td>

        <td>${item.tipo}</td>

        <td>${item.cantidad}</td>

        <td>
          $${Number(item.entry).toFixed(2)}
        </td>

        <td>
          $${totalInvertidoFila.toFixed(2)}
        </td>

        <td class="text-neg">
          $${Number(item.sl).toFixed(2)}
        </td>

        <td class="text-pos">
          $${Number(item.tp).toFixed(2)}
        </td>

        <td>
          ${selectorEstado}
        </td>

        <td style="display:flex; gap:4px;">

          ${botonCerrar}

          <button
            style="
              background:var(--neg-red);
              color:#fff;
              border:none;
              padding:4px 8px;
              border-radius:3px;
              cursor:pointer;
              font-size:11px;
            "
            onclick="
              event.stopPropagation();
              eliminarDelPortafolio(
                ${item.id}
              )
            "
          >
            Eliminar
          </button>

        </td>

      </tr>
    `;
  });

  html += `

          </tbody>

        </table>

      </div>

    </div>

    <div
      class="chart-card"
      style="flex:1; min-height:0;"
    >

      <div class="metrics-bar">

        <div class="m-item">

          <span class="lbl">
            OPERACIÓN
          </span>

          <span
            class="val"
            id="pf-ticker"
          >
            ---
          </span>

        </div>

      </div>

      <div
        id="tv_chart_portafolio"
        class="tv-chart"
      ></div>

    </div>

  </div>
  `;

  contenedor.innerHTML =
    html;

  const tickerAMostrar =
    activoPortafolioSeleccionado ||
    portafolio[0].ticker;

  seleccionarOperacionPortafolio(
    tickerAMostrar
  );
}


function seleccionarOperacionPortafolio(
  ticker
) {

  activoPortafolioSeleccionado =
    ticker;

  document
    .querySelectorAll(
      '#tbl-portafolio-body tr'
    )
    .forEach(r => {

      r.classList.toggle(
        'active-row',
        r.getAttribute(
          'data-ticker'
        ) === ticker
      );
    });

  const tickerEl =
    document.getElementById(
      'pf-ticker'
    );

  if (tickerEl) {
    tickerEl.innerText =
      ticker;
  }

  renderGraficoPortafolio(
    ticker
  );
}


function renderGraficoPortafolio(
  symbol
) {

  const container =
    document.getElementById(
      'tv_chart_portafolio'
    );

  if (!container) return;

  container.innerHTML = '';

  if (
    typeof TradingView !== 'undefined'
  ) {

    new TradingView.widget(
      opcionesGraficoCompleto(
        symbol,
        'D',
        'tv_chart_portafolio'
      )
    );
  }
}


async function cambiarEstadoManual(
  id,
  nuevoEstado
) {

  await DB.updatePosition(
    id,
    {
      estado: nuevoEstado
    }
  );

  await renderizarPortafolio();
}


async function eliminarDelPortafolio(
  id
) {

  await DB.deletePosition(id);

  await renderizarPortafolio();
}


async function cerrarOperacionManual(
  id,
  entry,
  tipo
) {

  const precioStr =
    prompt(
      '¿A qué precio cierras esta operación?'
    );

  if (precioStr === null) {
    return;
  }

  const closePrice =
    parseFloat(
      precioStr.replace(',', '.')
    );

  if (
    isNaN(closePrice) ||
    closePrice <= 0
  ) {

    alert(
      'Precio no válido.'
    );

    return;
  }

  const esLong =
    tipo !== 'Short';

  const ganadora =
    esLong
      ? closePrice > entry
      : closePrice < entry;

  const fechaCierre =
    new Date().toISOString();

  const tipoCambioCierre =
    await obtenerTipoCambioEURUSD(
      fechaCierre
    );

  await DB.updatePosition(
    id,
    {
      estado: 'CERRADA',
      resultado:
        ganadora
          ? 'GANADORA'
          : 'PERDEDORA',
      close_price:
        closePrice,
      closed_at:
        fechaCierre,
      tipo_cambio_cierre:
        tipoCambioCierre
    }
  );

  await renderizarPortafolio();
}


// ============================================================
// 7. LISTA DE SEGUIMIENTO
// ============================================================

let seguimientoTabCargada = false;
let activoSeguimientoSeleccionado = null;
let ultimasCotizacionesSeguimiento = {};


async function cargarPestanaSeguimiento() {

  const container =
    document.getElementById(
      'tab-seguimiento'
    );

  if (!container) return;

  if (!seguimientoTabCargada) {

    try {

      const response =
        await fetch(
          'tabs/tab2.html'
        );

      if (!response.ok) {

        throw new Error(
          'No se pudo cargar tabs/tab2.html'
        );
      }

      container.innerHTML =
        await response.text();

      seguimientoTabCargada =
        true;

    } catch (error) {

      console.error(
        'Error cargando la pestaña de seguimiento:',
        error
      );

      container.innerHTML =
        '<p style="color:var(--neg-red); padding:20px;">' +
        'Error al cargar tabs/tab2.html. Revisa la ruta.' +
        '</p>';

      return;
    }
  }

  await cargarListaSeguimiento();
}


async function agregarASeguimiento() {

  if (!activoSeleccionado) {
    return;
  }

  try {

    await DB.addToWatchlist(
      activoSeleccionado
    );

    alert(
      `👀 ${activoSeleccionado} añadido a tu Lista de Seguimiento.`
    );

  } catch (error) {

    alert(
      '❌ No se pudo añadir a la lista de seguimiento.'
    );
  }
}


async function agregarManualSeguimiento() {

  const input =
    document.getElementById(
      'inp-ticker-manual-seg'
    );

  const ticker =
    (
      input?.value || ''
    )
      .trim()
      .toUpperCase();

  if (!ticker) return;

  try {

    await DB.addToWatchlist(
      ticker
    );

    if (input) {
      input.value = '';
    }

    await cargarListaSeguimiento();

  } catch (error) {

    alert(
      '❌ No se pudo añadir el ticker.'
    );
  }
}


async function cargarListaSeguimiento() {

  const tbody =
    document.getElementById(
      'tbl-seguimiento-body'
    );

  if (!tbody) return;

  tbody.innerHTML =
    '<tr>' +
    '<td colspan="5" style="text-align:center; color:#787b86;">' +
    'Cargando...' +
    '</td>' +
    '</tr>';

  const items =
    await DB.getWatchlist();

  if (items.length === 0) {

    tbody.innerHTML =
      '<tr>' +
      '<td colspan="5" style="text-align:center; color:#787b86;">' +
      'Aún no sigues ningún activo. Añádelo desde el Scanner o escribe un ticker arriba.' +
      '</td>' +
      '</tr>';

    return;
  }

  const cotizaciones =
    await obtenerCotizaciones(
      items.map(
        i => i.ticker
      )
    );

  tbody.innerHTML = '';

  const filasPorTicker = {};

  items.forEach(
    (item, index) => {

      const cot =
        cotizaciones[item.ticker] ||
        {};

      const price =
        cot.regularMarketPrice ||
        0;

      const entrada =
        item.precio_entrada;

      const tr =
        document.createElement('tr');

      if (
        item.ticker ===
          activoSeguimientoSeleccionado ||
        (
          index === 0 &&
          !activoSeguimientoSeleccionado
        )
      ) {

        tr.classList.add(
          'active-row'
        );
      }

      tr.innerHTML = `

        <td>

          <button
            class="star-btn"
            onclick="
              event.stopPropagation();
              toggleFavoritoSeguimiento(
                '${item.ticker}',
                ${!!item.favorito}
              )
            "
          >
            ${
              item.favorito
                ? '⭐'
                : '☆'
            }
          </button>

        </td>

        <td>
          <b>${item.ticker}</b>
        </td>

        <td>
          $${price.toFixed(2)}
        </td>

        <td>

          <input
            type="number"
            step="0.01"
            value="${entrada ?? ''}"
            placeholder="—"
            style="
              width:70px;
              background:#2a2e39;
              color:#fff;
              border:1px solid #363c4e;
              border-radius:3px;
              padding:2px 4px;
              font-size:11px;
            "
            onclick="event.stopPropagation();"
            onchange="
              guardarPrecioEntrada(
                '${item.ticker}',
                this.value
              )
            "
          >

        </td>

        <td>

          <button
            class="star-btn"
            title="Abrir en TradingView"
            onclick="
              event.stopPropagation();
              window.open(
                'https://es.tradingview.com/chart/ZdAlHYYW/?symbol=' +
                '${item.ticker}',
                '_blank'
              )
            "
          >
            🔗
          </button>

          <button
            class="star-btn"
            title="Eliminar"
            onclick="
              event.stopPropagation();
              eliminarDeSeguimiento(
                '${item.ticker}'
              )
            "
          >
            🗑️
          </button>

        </td>
      `;

      tr.onclick = () =>
        seleccionarActivoSeguimiento(
          item.ticker,
          tr
        );

      filasPorTicker[item.ticker] =
        tr;

      tbody.appendChild(tr);
    }
  );

  ultimasCotizacionesSeguimiento =
    cotizaciones;

  const tickerActivo =
    activoSeguimientoSeleccionado ||
    items[0].ticker;

  seleccionarActivoSeguimiento(
    tickerActivo,
    filasPorTicker[tickerActivo]
  );
}


function seleccionarActivoSeguimiento(
  ticker,
  filaTr
) {

  activoSeguimientoSeleccionado =
    ticker;

  document
    .querySelectorAll(
      '#tbl-seguimiento-body tr'
    )
    .forEach(r =>
      r.classList.remove(
        'active-row'
      )
    );

  if (filaTr) {
    filaTr.classList.add(
      'active-row'
    );
  }

  const tickerEl =
    document.getElementById(
      'sg-ticker'
    );

  if (tickerEl) {
    tickerEl.innerText =
      ticker;
  }

  const cot =
    ultimasCotizacionesSeguimiento[
      ticker
    ] || {};

  const price =
    cot.regularMarketPrice ||
    0;

  const change =
    cot.regularMarketChangePercent ||
    0;

  const precioEl =
    document.getElementById(
      'sg-precio'
    );

  if (precioEl) {

    precioEl.innerText =
      `$${price.toFixed(2)}`;
  }

  const cambioEl =
    document.getElementById(
      'sg-cambio'
    );

  if (cambioEl) {

    cambioEl.innerText =
      `${
        change >= 0
          ? '+'
          : ''
      }${change.toFixed(2)}%`;

    cambioEl.className =
      `val ${
        change >= 0
          ? 'text-pos'
          : 'text-neg'
      }`;
  }

  if (price > 0) {

    const targetEstimado =
      price * 1.15;

    const peEl =
      document.getElementById(
        'inp-pe'
      );

    const slEl =
      document.getElementById(
        'inp-sl'
      );

    const tpEl =
      document.getElementById(
        'inp-tp'
      );

    if (peEl) {
      peEl.value =
        price.toFixed(2);
    }

    if (slEl) {
      slEl.value =
        (price * 0.95)
          .toFixed(2);
    }

    if (tpEl) {
      tpEl.value =
        targetEstimado.toFixed(2);
    }

    recalcularRisk();
  }

  renderGraficoSeguimiento(
    ticker
  );
}


async function toggleFavoritoSeguimiento(
  ticker,
  favoritoActual
) {

  await DB.toggleFavorito(
    ticker,
    !favoritoActual
  );

  await cargarListaSeguimiento();
}


async function guardarPrecioEntrada(
  ticker,
  valor
) {

  const precio =
    parseFloat(valor);

  await DB.setPrecioEntrada(
    ticker,
    isNaN(precio)
      ? null
      : precio
  );

  await cargarListaSeguimiento();
}


async function eliminarDeSeguimiento(
  ticker
) {

  await DB.removeFromWatchlist(
    ticker
  );

  if (
    activoSeguimientoSeleccionado ===
    ticker
  ) {
    activoSeguimientoSeleccionado =
      null;
  }

  await cargarListaSeguimiento();
}


// Gráfico TradingView completo para seguimiento
function renderGraficoSeguimiento(
  symbol
) {

  const container =
    document.getElementById(
      'tv_chart_seguimiento'
    );

  if (!container) return;

  container.innerHTML = '';

  if (
    typeof TradingView !== 'undefined'
  ) {

    new TradingView.widget(
      opcionesGraficoCompleto(
        symbol,
        'D',
        'tv_chart_seguimiento',
        ESTUDIOS_MME
      )
    );
  }
}


// ============================================================
// 8. CONTROL FISCAL
// ============================================================

let fiscalTabCargada = false;
let ultimoInformeFiscal = [];


async function cargarPestanaFiscal() {

  const container =
    document.getElementById(
      'tab-fiscal'
    );

  if (!container) return;

  if (!fiscalTabCargada) {

    try {

      const response =
        await fetch(
          'tabs/tab3.html'
        );

      if (!response.ok) {

        throw new Error(
          'No se pudo cargar tabs/tab3.html'
        );
      }

      container.innerHTML =
        await response.text();

      fiscalTabCargada =
        true;

      const selAnio =
        document.getElementById(
          'sel-fiscal-anio'
        );

      const anioActual =
        new Date().getFullYear();

      for (
        let a = anioActual;
        a >= anioActual - 5;
        a--
      ) {

        const opt =
          document.createElement(
            'option'
          );

        opt.value = a;
        opt.textContent = a;

        selAnio.appendChild(
          opt
        );
      }

    } catch (error) {

      console.error(
        'Error cargando la pestaña fiscal:',
        error
      );

      container.innerHTML =
        '<p style="color:var(--neg-red); padding:20px;">' +
        'Error al cargar tabs/tab3.html. Revisa la ruta.' +
        '</p>';

      return;
    }
  }

  await cargarInformeFiscal();
}


async function cargarInformeFiscal() {

  const tbody =
    document.getElementById(
      'tbl-fiscal-body'
    );

  const selAnio =
    document.getElementById(
      'sel-fiscal-anio'
    );

  if (!tbody || !selAnio) {
    return;
  }

  const anio =
    parseInt(
      selAnio.value,
      10
    );

  const todas =
    await DB.getPositions();

  const cerradas =
    todas.filter(p => {

      if (
        p.estado !== 'CERRADA' ||
        !p.closed_at
      ) {
        return false;
      }

      return (
        new Date(
          p.closed_at
        ).getFullYear() === anio
      );
    });

  ultimoInformeFiscal = [];

  for (
    const p of cerradas
  ) {

    const tcEntrada =
      p.tipo_cambio_entrada ||
      await obtenerTipoCambioEURUSD(
        p.created_at
      );

    const tcCierre =
      p.tipo_cambio_cierre ||
      await obtenerTipoCambioEURUSD(
        p.closed_at
      );

    const factor =
      p.tipo === 'Short'
        ? -1
        : 1;

    const entryEur =
      Number(p.entry) *
      (tcEntrada || 1);

    const closeEur =
      Number(p.close_price) *
      (tcCierre || 1);

    const importe =
      (
        closeEur -
        entryEur
      ) *
      Number(p.cantidad) *
      factor;

    ultimoInformeFiscal.push({
      ...p,
      importe,
      entryEur,
      closeEur,
      sinTipoCambio:
        !tcEntrada ||
        !tcCierre
    });
  }

  tbody.innerHTML = '';

  if (
    ultimoInformeFiscal.length === 0
  ) {

    tbody.innerHTML =
      '<tr>' +
      '<td colspan="9" style="text-align:center; color:#787b86;">' +
      'No hay operaciones cerradas en este año.' +
      '</td>' +
      '</tr>';

  } else {

    ultimoInformeFiscal.forEach(
      op => {

        const fechaCierre =
          op.closed_at
            ? new Date(
                op.closed_at
              ).toLocaleDateString()
            : '-';

        const colorClase =
          op.importe >= 0
            ? 'text-pos'
            : 'text-neg';

        tbody.innerHTML += `

          <tr>

            <td>
              ${fechaCierre}
            </td>

            <td>
              <b>${op.ticker}</b>
            </td>

            <td>
              ${op.tipo}
            </td>

            <td>
              ${op.cantidad}
            </td>

            <td>
              $${Number(op.entry).toFixed(2)}
              <span
                style="
                  color:#787b86;
                  font-size:10px;
                "
              >
                (${op.entryEur.toFixed(2)} €)
              </span>
            </td>

            <td>
              $${Number(op.close_price).toFixed(2)}
              <span
                style="
                  color:#787b86;
                  font-size:10px;
                "
              >
                (${op.closeEur.toFixed(2)} €)
              </span>
            </td>

            <td>
              ${
                op.resultado === 'GANADORA'
                  ? '✅ Ganadora'
                  : '❌ Perdedora'
              }
            </td>

            <td class="${colorClase}">

              ${
                op.importe >= 0
                  ? '+'
                  : ''
              }${op.importe.toFixed(2)} €

              <span
                style="
                  color:#787b86;
                  font-size:10px;
                "
              >
                (${
                  (
                    op.close_price -
                    op.entry
                  ) *
                  op.cantidad *
                  (
                    op.tipo === 'Short'
                      ? -1
                      : 1
                  )
                .toFixed(2)})
              </span>

              ${
                op.sinTipoCambio
                  ? ' ⚠️'
                  : ''
              }

            </td>

            <td
              style="
                display:flex;
                gap:4px;
              "
            >

              <button
                class="btn-secondary"
                style="
                  padding:4px 8px;
                  font-size:11px;
                "
                onclick="
                  editarOperacionFiscal(
                    ${op.id}
                  )
                "
              >
                Editar
              </button>

              <button
                style="
                  background:var(--neg-red);
                  color:#fff;
                  border:none;
                  padding:4px 8px;
                  border-radius:3px;
                  cursor:pointer;
                  font-size:11px;
                "
                onclick="
                  eliminarOperacionFiscal(
                    ${op.id}
                  )
                "
              >
                Eliminar
              </button>

            </td>

          </tr>
        `;
      }
    );
  }

  const ganancias =
    ultimoInformeFiscal
      .filter(o => o.importe > 0)
      .reduce(
        (s, o) =>
          s + o.importe,
        0
      );

  const perdidas =
    ultimoInformeFiscal
      .filter(o => o.importe < 0)
      .reduce(
        (s, o) =>
          s + o.importe,
        0
      );

  const neto =
    ganancias +
    perdidas;

  document.getElementById(
    'fis-ganancias'
  ).innerText =
    `${ganancias.toFixed(2)} €`;

  document.getElementById(
    'fis-perdidas'
  ).innerText =
    `${perdidas.toFixed(2)} €`;

  const netoEl =
    document.getElementById(
      'fis-neto'
    );

  netoEl.innerText =
    `${neto.toFixed(2)} €`;

  netoEl.className =
    `val ${
      neto >= 0
        ? 'text-pos'
        : 'text-neg'
    }`;

  document.getElementById(
    'fis-num'
  ).innerText =
    ultimoInformeFiscal.length;
}


async function editarOperacionFiscal(
  id
) {

  const op =
    ultimoInformeFiscal.find(
      o => o.id === id
    );

  if (!op) return;

  const nuevoEntry =
    prompt(
      'Precio de entrada (USD):',
      op.entry
    );

  if (
    nuevoEntry === null
  ) {
    return;
  }

  const nuevoClose =
    prompt(
      'Precio de cierre (USD):',
      op.close_price
    );

  if (
    nuevoClose === null
  ) {
    return;
  }

  const nuevaCantidad =
    prompt(
      'Cantidad:',
      op.cantidad
    );

  if (
    nuevaCantidad === null
  ) {
    return;
  }

  const nuevoTipo =
    prompt(
      'Tipo (Long/Short):',
      op.tipo
    );

  if (
    nuevoTipo === null
  ) {
    return;
  }

  const entry =
    parseFloat(
      String(
        nuevoEntry
      ).replace(',', '.')
    );

  const closePrice =
    parseFloat(
      String(
        nuevoClose
      ).replace(',', '.')
    );

  const cantidad =
    parseFloat(
      String(
        nuevaCantidad
      ).replace(',', '.')
    );

  const tipo =
    nuevoTipo
      .trim()
      .toLowerCase()
      .startsWith('s')
        ? 'Short'
        : 'Long';

  if (
    isNaN(entry) ||
    isNaN(closePrice) ||
    isNaN(cantidad)
  ) {

    alert(
      'Algún valor no es un número válido. No se ha guardado nada.'
    );

    return;
  }

  const esLong =
    tipo !== 'Short';

  const ganadora =
    esLong
      ? closePrice > entry
      : closePrice < entry;

  await DB.updatePosition(
    id,
    {
      entry,
      close_price:
        closePrice,
      cantidad,
      tipo,
      resultado:
        ganadora
          ? 'GANADORA'
          : 'PERDEDORA'
    }
  );

  await cargarInformeFiscal();
}


async function eliminarOperacionFiscal(
  id
) {

  if (
    !confirm(
      '¿Seguro que quieres eliminar esta operación del historial? No se puede deshacer.'
    )
  ) {
    return;
  }

  await DB.deletePosition(id);

  await cargarInformeFiscal();
}


function descargarPDFFiscal() {

  if (
    ultimoInformeFiscal.length === 0
  ) {

    alert(
      'No hay operaciones para exportar en este año.'
    );

    return;
  }

  if (
    typeof window.jspdf === 'undefined'
  ) {

    alert(
      'No se pudo cargar la librería de PDF. Revisa tu conexión e inténtalo de nuevo.'
    );

    return;
  }

  const { jsPDF } =
    window.jspdf;

  const doc =
    new jsPDF();

  const selAnio =
    document.getElementById(
      'sel-fiscal-anio'
    );

  const anio =
    selAnio?.value ||
    new Date().getFullYear();

  const ganancias =
    ultimoInformeFiscal
      .filter(o => o.importe > 0)
      .reduce(
        (s, o) =>
          s + o.importe,
        0
      );

  const perdidas =
    ultimoInformeFiscal
      .filter(o => o.importe < 0)
      .reduce(
        (s, o) =>
          s + o.importe,
        0
      );

  const neto =
    ganancias +
    perdidas;

  doc.setFontSize(16);

  doc.text(
    `Informe de operaciones cerradas - ${anio}`,
    14,
    18
  );

  doc.setFontSize(9);
  doc.setTextColor(120);

  doc.text(
    'Documento generado a partir de las operaciones registradas en el dashboard.\n' +
    'No sustituye el asesoramiento de un gestor o asesor fiscal para presentar la declaración.',
    14,
    26
  );

  doc.autoTable({

    startY: 38,

    head: [[
      'Fecha cierre',
      'Ticker',
      'Tipo',
      'Cantidad',
      'Entrada',
      'Cierre',
      'Resultado',
      'Importe (EUR)'
    ]],

    body:
      ultimoInformeFiscal.map(
        op => [

          op.closed_at
            ? new Date(
                op.closed_at
              ).toLocaleDateString()
            : '-',

          op.ticker,

          op.tipo,

          op.cantidad,

          `$${Number(op.entry).toFixed(2)} (${op.entryEur.toFixed(2)}€)`,

          `$${Number(op.close_price).toFixed(2)} (${op.closeEur.toFixed(2)}€)`,

          op.resultado === 'GANADORA'
            ? 'Ganadora'
            : 'Perdedora',

          `${
            op.importe >= 0
              ? '+'
              : ''
          }${op.importe.toFixed(2)} €${
            op.sinTipoCambio
              ? ' (!)'
              : ''
          }`
        ]
      ),

    styles: {
      fontSize: 8
    },

    headStyles: {
      fillColor: [
        41,
        98,
        255
      ]
    }
  });

  const finalY =
    doc.lastAutoTable.finalY +
    10;

  doc.setFontSize(11);
  doc.setTextColor(0);

  doc.text(
    `Ganancias totales: ${ganancias.toFixed(2)} €`,
    14,
    finalY
  );

  doc.text(
    `Pérdidas totales: ${perdidas.toFixed(2)} €`,
    14,
    finalY + 7
  );

  doc.setFont(
    undefined,
    'bold'
  );

  doc.text(
    `Resultado neto: ${neto.toFixed(2)} €`,
    14,
    finalY + 14
  );

  doc.save(
    `operaciones_fiscal_${anio}.pdf`
  );
}


// ============================================================
// AUTENTICACIÓN
// ============================================================

async function obtenerTokenSesion() {

  const { data } =
    await supabaseClient.auth.getSession();

  return (
    data?.session?.access_token ||
    SUPABASE_KEY
  );
}


function mostrarApp() {

  document.getElementById(
    'login-screen'
  ).style.display =
    'none';

  document.getElementById(
    'app-content'
  ).style.display =
    'block';

  cargarPestanaScanner();
}


async function iniciarSesion() {

  const email =
    document.getElementById(
      'login-email'
    )?.value || '';

  const password =
    document.getElementById(
      'login-password'
    )?.value || '';

  const errorEl =
    document.getElementById(
      'login-error'
    );

  if (errorEl) {
    errorEl.style.display =
      'none';
  }

  const { error } =
    await supabaseClient.auth
      .signInWithPassword({
        email,
        password
      });

  if (error) {

    if (errorEl) {

      errorEl.textContent =
        'Email o contraseña incorrectos.';

      errorEl.style.display =
        'block';
    }

    return;
  }

  mostrarApp();
}


async function cerrarSesion() {

  await supabaseClient.auth.signOut();

  document.getElementById(
    'app-content'
  ).style.display =
    'none';

  document.getElementById(
    'login-screen'
  ).style.display =
    'flex';

  document.getElementById(
    'login-email'
  ).value = '';

  document.getElementById(
    'login-password'
  ).value = '';
}


// ============================================================
// 9. DIVERGENCIAS MACD
// ============================================================

let divergenciasTabCargada = false;


async function cargarPestanaDivergencias() {

  const container =
    document.getElementById(
      'tab-divergencias'
    );

  if (!container) return;

  if (!divergenciasTabCargada) {

    try {

      const response =
        await fetch(
          'tabs/tab4.html'
        );

      if (!response.ok) {

        throw new Error(
          'No se pudo cargar tabs/tab4.html'
        );
      }

      container.innerHTML =
        await response.text();

      divergenciasTabCargada =
        true;

    } catch (error) {

      console.error(
        'Error cargando la pestaña de divergencias:',
        error
      );

      container.innerHTML =
        '<p style="color:var(--neg-red); padding:20px;">' +
        'Error al cargar tabs/tab4.html. Revisa la ruta.' +
        '</p>';

      return;
    }
  }

  await cargarDivergencias();
}


async function cargarDivergencias() {

  const tbody =
    document.getElementById(
      'tbl-divergencias-body'
    );

  if (!tbody) return;

  tbody.innerHTML =
    '<tr>' +
    '<td colspan="5" style="text-align:center; color:#787b86;">' +
    'Cargando...' +
    '</td>' +
    '</tr>';

  const divergencias =
    await DB.getDivergencias();

  if (
    divergencias.length === 0
  ) {

    tbody.innerHTML =
      '<tr>' +
      '<td colspan="5" style="text-align:center; color:#787b86;">' +
      'No hay divergencias detectadas todavía. Se calculan una vez al día.' +
      '</td>' +
      '</tr>';

    return;
  }

  tbody.innerHTML = '';

  divergencias.forEach(
    d => {

      const esAlcista =
        d.tipo === 'ALCISTA';

      const fecha =
        d.detectado_en
          ? new Date(
              d.detectado_en
            ).toLocaleDateString()
          : '-';

      const tr =
        document.createElement('tr');

      tr.innerHTML = `

        <td>
          <b>${d.ticker}</b>
        </td>

        <td class="${
          esAlcista
            ? 'text-pos'
            : 'text-neg'
        }">
          ${
            esAlcista
              ? '📈 Alcista'
              : '📉 Bajista'
          }
        </td>

        <td>
          $${Number(d.precio).toFixed(2)}
        </td>

        <td>
          ${fecha}
        </td>

        <td>

          <button
            class="star-btn"
            title="Abrir en TradingView"
            onclick="
              window.open(
                'https://es.tradingview.com/chart/ZdAlHYYW/?symbol=' +
                '${d.ticker}',
                '_blank'
              )
            "
          >
            🔗
          </button>

        </td>
      `;

      tbody.appendChild(tr);
    }
  );
}


// ============================================================
// INICIALIZACIÓN
// ============================================================

window.addEventListener(
  'DOMContentLoaded',
  async () => {

    const { data } =
      await supabaseClient.auth.getSession();

    if (data?.session) {

      mostrarApp();

    } else {

      document.getElementById(
        'login-screen'
      ).style.display =
        'flex';
    }
  }
);
