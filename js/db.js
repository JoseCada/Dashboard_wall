// Dashboard_wall
const SUPABASE_URL = 'https://gfppjofgirohuwzxmayu.supabase.co';
const SUPABASE_KEY = 'sb_publishable_RX5g1hYs0cqL4eyUOTONeg_ZhZOFms_';

const supabaseClient = supabase.createClient(
    SUPABASE_URL,
    SUPABASE_KEY
);

// QUANT LAB
const QUANT_LAB_URL = 'https://qezwrxcoqdkabgiqzulp.supabase.co';
const QUANT_LAB_KEY = 'sb_publishable_Le-QbOdYTOXsGNR95vwJ2Q_bAOaNoiU';

const quantLabClient = supabase.createClient(
    QUANT_LAB_URL,
    QUANT_LAB_KEY
);

// ============================================================================
// OBJETO DB: MÉTODOS CRUD
// ============================================================================
const DB = {

    // ------------------------------------------------------------------------
    // TICKERS DE TU BROKER (Revolut)
    // ------------------------------------------------------------------------

    async getBrokerTickers() {
        try {
            const { data, error } = await supabaseClient
                .from('broker_tickers')
                .select('ticker');

            if (error) throw error;
            return data ? data.map(row => row.ticker) : [];
        } catch (error) {
            console.error('Error al obtener los tickers del broker:', error.message);
            return [];
        }
    },

    async addBrokerTicker(ticker) {
        try {
            const { error } = await supabaseClient
                .from('broker_tickers')
                .insert([{ ticker: ticker.toUpperCase(), created_at: new Date().toISOString() }]);

            if (error && error.code !== '23505') throw error;
            return true;
        } catch (error) {
            console.error('Error al añadir el ticker del broker:', error.message);
            throw error;
        }
    },

    async removeBrokerTicker(ticker) {
        try {
            const { error } = await supabaseClient
                .from('broker_tickers')
                .delete()
                .eq('ticker', ticker.toUpperCase());

            if (error) throw error;
            return true;
        } catch (error) {
            console.error('Error al eliminar el ticker del broker:', error.message);
            return false;
        }
    },

    // Precios cacheados por Google Finance
    async getGoogleFinancePrices() {
        try {
            const { data, error } = await supabaseClient
                .from('google_finance_prices')
                .select('ticker, precio, cambio_pct, actualizado_en');

            if (error) throw error;
            return data || [];
        } catch (error) {
            console.error('Error al obtener precios de Google Finance:', error.message);
            return [];
        }
    },

    // Divergencias MACD
    async getDivergencias() {
        try {
            const { data, error } = await supabaseClient
                .from('macd_divergences')
                .select('ticker, tipo, precio, detectado_en')
                .not('tipo', 'is', null)
                .order('detectado_en', { ascending: false });

            if (error) throw error;
            return data || [];
        } catch (error) {
            console.error('Error al obtener las divergencias MACD:', error.message);
            return [];
        }
    }

    // ------------------------------------------------------------------------
    // PESTAÑA 1 Y 2: LISTA DE SEGUIMIENTO
    // ------------------------------------------------------------------------

    async getWatchlist() {
        try {
            const { data, error } = await supabaseClient
                .from('watchlist')
                .select('ticker, favorito, precio_entrada, created_at, color')
                .order('favorito', { ascending: false })
                .order('created_at', { ascending: false });

            if (error) throw error;
            return data || [];
        } catch (error) {
            console.error('Error al obtener la lista de seguimiento:', error.message);
            return [];
        }
    },

    async toggleFavorito(ticker, favorito) {
        try {
            const { error } = await supabaseClient
                .from('watchlist')
                .update({ favorito })
                .eq('ticker', ticker);

            if (error) throw error;
            return true;
        } catch (error) {
            console.error('Error al actualizar favorito:', error.message);
            return false;
        }
    },

    async setPrecioEntrada(ticker, precio) {
        try {
            const { error } = await supabaseClient
                .from('watchlist')
                .update({ precio_entrada: precio })
                .eq('ticker', ticker);

            if (error) throw error;
            return true;
        } catch (error) {
            console.error('Error al guardar el precio de entrada:', error.message);
            return false;
        }
    },

        async updateWatchlistColor(ticker, color) {
        try {
            const coloresPermitidos = [
                'red',
                'orange',
                'yellow',
                'green',
                null
            ];

            if (!coloresPermitidos.includes(color)) {
                throw new Error('Color no válido');
            }

            const { error } = await supabaseClient
                .from('watchlist')
                .update({ color })
                .eq('ticker', ticker.toUpperCase());

            if (error) throw error;

            return true;

        } catch (error) {
            console.error(
                'Error al actualizar el color del seguimiento:',
                error.message
            );
            return false;
        }
    },

    async addToWatchlist(ticker) {
        try {
            const { data, error } = await supabaseClient
                .from('watchlist')
                .insert([{ ticker: ticker.toUpperCase(), created_at: new Date().toISOString() }]);

            if (error && error.code !== '23505') throw error;
            return true;
        } catch (error) {
            console.error('Error al añadir a seguimiento:', error.message);
            throw error;
        }
    },

    async removeFromWatchlist(ticker) {
        try {
            const { error } = await supabaseClient
                .from('watchlist')
                .delete()
                .eq('ticker', ticker);

            if (error) throw error;
            return true;
        } catch (error) {
            console.error('Error al eliminar de seguimiento:', error.message);
            return false;
        }
    },

    // ------------------------------------------------------------------------
    // ACTIVO SELECCIONADO PARA OPERAR
    // ------------------------------------------------------------------------

    async getSelectedAsset() {
        try {
            const { data, error } = await supabaseClient
                .from('selected_asset')
                .select('ticker')
                .eq('id', 1)
                .single();

            if (error && error.code !== 'PGRST116') throw error;
            return data ? data.ticker : 'NASDAQ:AAPL';
        } catch (error) {
            console.error('Error al obtener el activo seleccionado:', error.message);
            return 'NASDAQ:AAPL';
        }
    },

    async setSelectedAsset(ticker) {
        try {
            const { error } = await supabaseClient
                .from('selected_asset')
                .upsert({ id: 1, ticker: ticker.toUpperCase(), updated_at: new Date() });

            if (error) throw error;
            return true;
        } catch (error) {
            console.error('Error al guardar el activo seleccionado:', error.message);
            return false;
        }
    },

    // ------------------------------------------------------------------------
    // POSICIONES GUARDADAS
    // ------------------------------------------------------------------------

    async getPositions() {
        try {
            const { data, error } = await supabaseClient
                .from('positions')
                .select('*')
                .order('created_at', { ascending: false });

            if (error) throw error;
            return data || [];
        } catch (error) {
            console.error('Error al obtener las posiciones:', error.message);
            return [];
        }
    },

    async addPosition(position) {
        try {
            const { data, error } = await supabaseClient
                .from('positions')
                .insert([{
                    ticker: position.ticker.toUpperCase(),
                    tipo: position.tipo,
                    entry: position.entry,
                    sl: position.sl,
                    tp: position.tp,
                    cantidad: position.cantidad || 1,
                    precio_creacion: position.precioCreacion || position.entry,
                    tipo_cambio_entrada: position.tipoCambioEntrada || null,
                    estado: 'PENDIENTE'
                }])
                .select();

            if (error) throw error;
            return data;
        } catch (error) {
            console.error('Error al guardar la posición:', error.message);
            throw error;
        }
    },

    async updatePosition(id, updates) {
        try {
            const { error } = await supabaseClient
                .from('positions')
                .update(updates)
                .eq('id', id);

            if (error) throw error;
            return true;
        } catch (error) {
            console.error('Error al actualizar la posición:', error.message);
            return false;
        }
    },

    async deletePosition(id) {
        try {
            const { error } = await supabaseClient
                .from('positions')
                .delete()
                .eq('id', id);

            if (error) throw error;
            return true;
        } catch (error) {
            console.error('Error al eliminar la posición:', error.message);
            return false;
        }
    },

    // ------------------------------------------------------------------------
    // LIBRO DE OPERACIONES Y CARTERA (FIFO)
    // ------------------------------------------------------------------------

    async getTrades() {
        try {
            const { data, error } = await supabaseClient
                .from('trades')
                .select('*')
                .order('date', { ascending: false });

            if (error) throw error;
            return data || [];
        } catch (error) {
            console.error('Error al obtener operaciones:', error.message);
            return [];
        }
    },

    async addTrade(trade) {
        try {
            const { data, error } = await supabaseClient
                .from('trades')
                .insert([{
                    ticker: trade.ticker,
                    date: trade.date,
                    shares: trade.shares,
                    buy_price: trade.buyPrice,
                    status: 'ABIERTA',
                    notes: trade.notes || ''
                }])
                .select();

            if (error) throw error;
            return data;
        } catch (error) {
            console.error('Error al insertar la operación:', error.message);
            throw error;
        }
    },

    async closeTrade(id, sellPrice) {
        try {
            const { error } = await supabaseClient
                .from('trades')
                .update({
                    sell_price: sellPrice,
                    status: 'CERRADA'
                })
                .eq('id', id);

            if (error) throw error;
            return true;
        } catch (error) {
            console.error('Error al cerrar la operación:', error.message);
            return false;
        }
    },

    // ------------------------------------------------------------------------
    // SCANNER DE MERCADO: GANADORES Y PERDEDORES
    // Datos procedentes de QUANT LAB
    // ------------------------------------------------------------------------

    
    async getMarketScreener() {
        try {
            const { data, error } = await quantLabClient
                .rpc('get_market_screener');

            if (error) throw error;

            console.log(
                'Scanner QUANT LAB:',
                data?.length || 0,
                'registros recibidos'
            );

            return data || [];

        } catch (error) {
            console.error(
                'Error al obtener el scanner de QUANT LAB:',
                error.message
            );
            return [];
        }
    }

};
