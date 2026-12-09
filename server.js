const express = require("express");
const cors = require("cors");
const path = require("path");
const Airtable = require("airtable");
const multer = require("multer");

const app = express();
const PORT = process.env.PORT || 3000;

// =====================================
// CONFIGURACIÓN GENERAL
// =====================================

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(express.static(path.join(__dirname, "public")));

// =====================================
// CONEXIÓN CON AIRTABLE
// =====================================

const AIRTABLE_TOKEN = process.env.AIRTABLE_TOKEN;
const AIRTABLE_BASE_ID = process.env.AIRTABLE_BASE_ID;

if (!AIRTABLE_TOKEN || !AIRTABLE_BASE_ID) {
    console.error("Faltan las credenciales de Airtable.");
    process.exit(1);
}

const base = new Airtable({
    apiKey: AIRTABLE_TOKEN
}).base(AIRTABLE_BASE_ID);

// Tablas
const TABLA_REFRIGERADORES = "Refrigeradores";
const TABLA_TERMOMETROS = "Termómetros";
const TABLA_REGISTROS = "Registros de Temperatura y Humedad";

// =====================================
// FUNCIONES AUXILIARES
// =====================================

function responderError(res, error) {
    console.error(error);

    res.status(500).json({
        correcto: false,
        mensaje: "Ocurrió un error en el servidor."
    });
}

function camposPublicosTermometro(campos) {
    const copia = { ...campos };

    // No enviar información de contraseña al navegador.
    delete copia["Contraseña de acceso"];

    return copia;
}

// =====================================
// CONFIGURACIÓN DE ARCHIVOS
// =====================================

const almacenamiento = multer.memoryStorage();

const subirArchivo = multer({
    storage: almacenamiento,
    limits: {
        fileSize: 10 * 1024 * 1024
    }
});

// =====================================
// COMPROBAR SERVIDOR
// =====================================

app.get("/api/estado", (req, res) => {
    res.json({
        correcto: true,
        mensaje: "Sistema de Monitoreo de Temperatura y Humedad funcionando."
    });
});

// =====================================
// CONSULTAR REFRIGERADORES
// =====================================

app.get("/api/refrigeradores", async (req, res) => {
    try {
        const registros = await base(TABLA_REFRIGERADORES)
            .select()
            .all();

        const datos = registros.map(registro => ({
            id: registro.id,
            campos: registro.fields
        }));

        res.json({
            correcto: true,
            datos
        });
    } catch (error) {
        responderError(res, error);
    }
});

// =====================================
// CONSULTAR UN REFRIGERADOR
// =====================================

app.get("/api/refrigerador/:id", async (req, res) => {
    try {
        const registro = await base(TABLA_REFRIGERADORES)
            .find(req.params.id);

        res.json({
            correcto: true,
            id: registro.id,
            campos: registro.fields
        });
    } catch (error) {
        res.status(404).json({
            correcto: false,
            mensaje: "No se encontró el refrigerador."
        });
    }
});

// =====================================
// CONSULTAR TERMÓMETROS
// =====================================

app.get("/api/termometros", async (req, res) => {
    try {
        const registros = await base(TABLA_TERMOMETROS)
            .select()
            .all();

        const datos = registros.map(registro => ({
            id: registro.id,
            campos: camposPublicosTermometro(registro.fields)
        }));

        res.json({
            correcto: true,
            datos
        });
    } catch (error) {
        responderError(res, error);
    }
});

// =====================================
// CONSULTAR UN TERMÓMETRO
// =====================================

app.get("/api/termometro/:id", async (req, res) => {
    try {
        const registro = await base(TABLA_TERMOMETROS)
            .find(req.params.id);

        res.json({
            correcto: true,
            id: registro.id,
            campos: camposPublicosTermometro(registro.fields)
        });
    } catch (error) {
        res.status(404).json({
            correcto: false,
            mensaje: "No se encontró el termómetro."
        });
    }
});

// =====================================
// CONSULTAR REGISTROS DE TEMPERATURA
// =====================================

app.get("/api/registros/:termometroId", async (req, res) => {
    try {
        const termometroId = req.params.termometroId;

        const registros = await base(TABLA_REGISTROS)
            .select()
            .all();

        const filtrados = registros.filter(registro => {
            const relacionados =
                registro.fields["Termómetro relacionado"] || [];

            return relacionados.includes(termometroId);
        });

        const datos = filtrados.map(registro => ({
            id: registro.id,
            campos: registro.fields
        }));

        res.json({
            correcto: true,
            datos
        });
    } catch (error) {
        responderError(res, error);
    }
});

// =====================================
// GUARDAR UNA MEDICIÓN SIN CONTRASEÑA
// =====================================

app.post("/api/registros", async (req, res) => {
    try {
        const {
            termometroId,
            turno,
            temperatura,
            humedad,
            responsable,
            observaciones
        } = req.body;

        // Comprobar que el termómetro sea válido.
        if (
            typeof termometroId !== "string" ||
            !/^rec[a-zA-Z0-9]{14}$/.test(termometroId)
        ) {
            return res.status(400).json({
                correcto: false,
                mensaje: "El termómetro seleccionado no es válido."
            });
        }

        // Validar turno.
        if (!["Mañana", "Tarde", "Noche"].includes(turno)) {
            return res.status(400).json({
                correcto: false,
                mensaje: "Selecciona el turno de mañana, tarde o noche."
            });
        }

        // Validar temperatura.
        const valorTemperatura = Number(temperatura);

        if (
            temperatura === undefined ||
            temperatura === null ||
            temperatura === "" ||
            !Number.isFinite(valorTemperatura)
        ) {
            return res.status(400).json({
                correcto: false,
                mensaje: "Ingresa una temperatura válida."
            });
        }

        // Validar humedad.
        const valorHumedad =
            humedad === undefined || humedad === null || humedad === ""
                ? null
                : Number(humedad);

        if (
            valorHumedad !== null &&
            (
                !Number.isFinite(valorHumedad) ||
                valorHumedad < 0 ||
                valorHumedad > 100
            )
        ) {
            return res.status(400).json({
                correcto: false,
                mensaje: "La humedad debe estar entre 0 y 100 %."
            });
        }

        // Validar responsable.
        if (
            typeof responsable !== "string" ||
            !responsable.trim() ||
            responsable.trim().length > 150
        ) {
            return res.status(400).json({
                correcto: false,
                mensaje: "Ingresa el nombre del responsable."
            });
        }

        // Validar observaciones.
        if (
            observaciones !== undefined &&
            (
                typeof observaciones !== "string" ||
                observaciones.length > 5000
            )
        ) {
            return res.status(400).json({
                correcto: false,
                mensaje: "Las observaciones no son válidas."
            });
        }

        // Comprobar que el termómetro existe.
        const termometro = await base(TABLA_TERMOMETROS)
            .find(termometroId);

        const camposTermometro = termometro.fields;

        // Determinar si el instrumento requiere humedad.
        const tipoInstrumento =
            camposTermometro["Tipo de instrumento"] || "";

        const requiereHumedad =
            /termohigrómetro|registrador/i.test(tipoInstrumento);

        if (requiereHumedad && valorHumedad === null) {
            return res.status(400).json({
                correcto: false,
                mensaje: "Ingresa la humedad de este termohigrómetro."
            });
        }

        // No permitir registros de instrumentos fuera de servicio.
        if (
            camposTermometro["Estado del termómetro"] === "Fuera de servicio"
        ) {
            return res.status(400).json({
                correcto: false,
                mensaje: "No se pueden registrar mediciones de un termómetro fuera de servicio."
            });
        }

        // Obtener refrigerador relacionado.
        const refrigeradores =
            camposTermometro["Refrigerador relacionado"] || [];

        // Preparar información para Airtable.
        const campos = {
            "Termómetro relacionado": [termometroId],
            "Fecha y hora": new Date().toISOString(),
            "Turno": turno,
            "Temperatura (°C)": valorTemperatura,
            "Responsable": responsable.trim()
        };

        if (valorHumedad !== null) {
            campos["Humedad (%)"] = valorHumedad;
        }

        if (refrigeradores.length > 0) {
            campos["Refrigerador relacionado"] = refrigeradores;
        }

        if (observaciones && observaciones.trim()) {
            campos["Observaciones"] = observaciones.trim();
        }

        // Crear registro en Airtable.
        const nuevoRegistro = await base(TABLA_REGISTROS)
            .create(campos);

        res.status(201).json({
            correcto: true,
            mensaje: "La medición se guardó correctamente.",
            datos: {
                id: nuevoRegistro.id,
                campos: nuevoRegistro.fields
            }
        });

    } catch (error) {
        responderError(res, error);
    }
});

// =====================================
// INICIAR SERVIDOR
// =====================================

app.listen(PORT, () => {
    console.log(
        `Servidor funcionando en http://localhost:${PORT}`
    );
});