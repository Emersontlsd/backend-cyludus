const SOURCE = "refund-reconciliation";

const EVENTOS_VALIDOS = new Set([
  "REFUND_RECONCILIATION_COMPLETED",
  "REFUND_RECONCILIATION_SKIPPED_LOCKED",
  "REFUND_RECONCILIATION_FAILED",
]);

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ISO_UTC =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

  function objetoValido(valor) {
    return (
        valor !== null &&
        typeof valor === "object" &&
        !Array.isArray(valor)
    );
  }

  function interpretarTimestamp(valor) {
    if (
        typeof valor !== "string" ||
        !ISO_UTC.test(valor)
    ) {
        return null;
    }

    const data = new Date(valor);

    if (
      !Number.isFinite(data.getTime()) ||
      data.toISOString() !== valor
    ) {
        return null;
    }

    return data.getTime();
  }

  function identificadorValido(valor) {
    return (
        typeof valor === "string" &&
        UUID_V4.test(valor)
    );
  }

  export function analisarPrazosReconciliacao(
    manifesto,
    registros,
    { referencia } = {},
  ) {
    if (
        !objetoValido(manifesto) ||
        manifesto.schemaVersion !== 1 ||
        !Array.isArray(manifesto.expectedExecutions)
    ) {
        throw new TypeError(
            "Manifesto de execuções inválido.",
        );
    }

    if (!Array.isArray(registros)) {
        throw new TypeError(
            "Os registros devem ser um array.",
        );
    }

    const referenciaMs = interpretarTimestamp(referencia);

    if (referenciaMs === null) {
        throw new TypeError(
            "Informe um timestamp UTC de referência válido.",
        );
    }

    const esperadas = new Map();
    const eventos = new Map();
    const resultados = [];

    for (const execucao of manifesto.expectedExecutions) {
        if (
            !objetoValido(execucao) ||
            !identificadorValido(execucao.executionId) ||
            (
                execucao.expectedEvent !== undefined &&
                !EVENTOS_VALIDOS.has(execucao.expectedEvent)
            )
        ) {
            throw new TypeError(
                "Execução esperada inválida.",
            );
        }

        const executionId = execucao.executionId.toLowerCase();

        if (esperadas.has(executionId)) {
            throw new TypeError(
                `Execução duplicada no manifesto: ${executionId}`,
            );
        }

        const possuiPrazo = execucao.expectedBy !== undefined;

        const prazoMs = possuiPrazo
            ? interpretarTimestamp(execucao.expectedBy)
            : null;

        if (possuiPrazo && prazoMs === null) {
            throw new TypeError(
                `Prazo inválido para a execução: ${executionId}`,
            );
        }

        esperadas.set(executionId, {
            expectedBy: execucao.expectedBy ?? null,
            prazoMs,
        });
    }

    for (const registro of registros) {
        if (
            !objetoValido(registro) ||
            registro.source === SOURCE ||
            !EVENTOS_VALIDOS.has(registro.event) ||
            !identificadorValido(registro.executionId)
        ) {
            continue;
        }

        const executionId = registro.executionId.toLowerCase();

        if (!esperadas.has(executionId)) {
            continue;
        }

        const timestampMs = interpretarTimestamp(registro.timestamp);

        // Eventos posteriores à referência não são
        // considerados na avaliação retrospectiva.
        if (
            timestampMs !== null &&
            timestampMs > referenciaMs
        ) {
            continue;
        }

        if (!eventos.has(executionId)) {
            eventos.set(executionId, []);
        }

        eventos.get(executionId).push({
            timestamp: registro.timestamp ?? null,
            timestampMs,
        });
    }

    for (const [executionId, execucao] of esperadas) {
        const registrosExecucao = eventos.get(executionId) ?? [];

        const resultado = {
            executionId,
            expectedBy: execucao.expectedBy,
            timestamp: null,
            status: null,
            atrasoMs: null,
        };

        if (registrosExecucao.length > 1) {
            resultado.status = "DUPLICATE_EVENT";
        } else if (
            registrosExecucao.length === 1 &&
            registrosExecucao[0].timestampMs === null
        ) {
            resultado.status = "INVALID_TIMESTAMP";
        } else if (execucao.prazoMs === null) {
            resultado.status = "NO_DEADLINE";
        } else if (registrosExecucao.length === 0) {
            if (referenciaMs > execucao.prazoMs) {
                resultado.status = "OVERDUE";
                resultado.atrasoMs = referenciaMs - execucao.prazoMs;
            } else {
                resultado.status = "PENDING";
            }
        } else {
            const evento = registrosExecucao[0];

            resultado.timestamp = evento.timestamp;

            if (evento.timestampMs <= execucao.prazoMs) {
                resultado.status = "ON_TIME";
                resultado.atrasoMs = 0;
            } else {
                resultado.status = "LATE";
                resultado.atrasoMs = evento.timestampMs - execucao.prazoMs;
            }
        }

        resultados.push(resultado);
    }

    const indicadores = {
        ON_TIME: 0,
        LATE: 0,
        PENDING: 0,
        OVERDUE: 0,
        INVALID_TIMESTAMP: 0,
        NO_DEADLINE: 0,
        DUPLICATE_EVENT: 0,
    };

    for (const resultado of resultados) {
        indicadores[resultado.status]++;
    }

    const totalProblemas =
        indicadores.LATE +
        indicadores.OVERDUE +
        indicadores.INVALID_TIMESTAMP +
        indicadores.DUPLICATE_EVENT;

        return {
            aprovado: totalProblemas === 0,
            referencia,
            totalEsperadas: esperadas.size,
            totalProblemas,
            indicadores,
            resultados,
        };
  }