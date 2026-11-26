
import {
  validarManifestoAgendamentoReconciliacao,
} from "./refund-reconciliation.schedule.js";

import {
  validarExecutionId,
} from "./refund-reconciliation.execution-id.js";

import {
  analisarIntegridadeReconciliacao,
} from "./refund-reconciliation.integrity.js";

import {
  analisarCompletudeReconciliacao,
} from "./refund-reconciliation.completeness.js";

import {
  analisarConsistenciaTemporalReconciliacao,
} from "./refund-reconciliation.temporal.js";

import {
  analisarPrazosReconciliacao,
} from "./refund-reconciliation.deadline.js";

const SOURCE = "refund-reconciliation";

const EVENTOS_VALIDOS = new Set([
  "REFUND_RECONCILIATION_COMPLETED",
  "REFUND_RECONCILIATION_SKIPPED_LOCKED",
  "REFUND_RECONCILIATION_FAILED",
]);

const ISO_UTC =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const STATUS_PROBLEMATICOS = new Set([
  "LATE",
  "OVERDUE",
  "BEFORE_SCHEDULE",
  "INVALID_TIMESTAMP",
  "DUPLICATE_EVENT",
]);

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
    valor.length !== 24 ||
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

function ehEventoTerminal(registro) {
  return (
    objetoValido(registro) &&
    registro.source !== SOURCE &&
    EVENTOS_VALIDOS.has(registro.event) &&
    ("status" in registro || "exitCode" in registro)
  );
}

function adicionarProblema(
  problemas,
  origem,
  tipo,
  executionId = null,
  detalhe = null,
) {
  problemas.push({
    origem,
    tipo,
    executionId,
    detalhe,
  });
}

export function analisarOperacaoReconciliacao(
  manifesto,
  registros,
  { referencia } = {},
) {
  const planejamento =
    validarManifestoAgendamentoReconciliacao(manifesto);

  if (!Array.isArray(registros)) {
    throw new TypeError(
      "Os registros devem ser fornecidos em um array.",
    );
  }

  const referenciaMs = interpretarTimestamp(referencia);

  if (referenciaMs === null) {
    throw new TypeError(
      "Informe um timestamp UTC de referência válido.",
    );
  }

  const problemas = [];
  const registrosObservados = [];
  const eventosPorExecucao = new Map();

  let totalRegistrosFuturos = 0;

  // 1. Delimitação dos registros observáveis.

  for (const [indice, registro] of registros.entries()) {
    if (!objetoValido(registro)) {
      registrosObservados.push(registro);
      continue;
    }

    const timestampMs = interpretarTimestamp(
      registro.timestamp,
    );

    if (
      timestampMs !== null &&
      timestampMs > referenciaMs
    ) {
      totalRegistrosFuturos++;
      continue;
    }

    registrosObservados.push(registro);

    const registroReconciliacao =
      registro.source === SOURCE ||
      EVENTOS_VALIDOS.has(registro.event);

    if (
      registroReconciliacao &&
      !validarExecutionId(registro.executionId)
    ) {
      adicionarProblema(
        problemas,
        "OPERATIONAL",
        "INVALID_EXECUTION_ID",
        null,
        { indice },
      );

      continue;
    }

    if (!ehEventoTerminal(registro)) {
      continue;
    }

    const executionId =
      registro.executionId.toLowerCase();

    if (!eventosPorExecucao.has(executionId)) {
      eventosPorExecucao.set(executionId, []);
    }

    eventosPorExecucao.get(executionId).push({
      event: registro.event,
      timestamp: registro.timestamp ?? null,
      timestampMs,
    });
  }

  // 2. Reutilização dos analisadores existentes.

  const integridade =
    analisarIntegridadeReconciliacao(
      registrosObservados,
    );

  const completude =
    analisarCompletudeReconciliacao(
      planejamento,
      registrosObservados,
    );

  const temporal =
    analisarConsistenciaTemporalReconciliacao(
      registrosObservados,
      {
        inicio: "0000-01-01T00:00:00.000Z",
        fim: referencia,
      },
    );

  const prazos =
    analisarPrazosReconciliacao(
      planejamento,
      registrosObservados,
      { referencia },
    );

  // 3. Consolidação dos problemas de integridade.

  for (const problema of integridade.problemas) {
    adicionarProblema(
      problemas,
      "INTEGRITY",
      problema.tipo,
      problema.executionId,
      problema.detalhe ?? null,
    );
  }

  // 4. Consolidação dos problemas temporais.

  for (const problema of temporal.problemas) {
    adicionarProblema(
      problemas,
      "TEMPORAL",
      problema.tipo,
      problema.executionId,
      problema.detalhe ?? null,
    );
  }

  // 5. Classificação individual das execuções.

  const resultados = [];

  const indicadores = {
    SCHEDULED: 0,
    PENDING: 0,
    ON_TIME: 0,
    LATE: 0,
    OVERDUE: 0,
    BEFORE_SCHEDULE: 0,
    INVALID_TIMESTAMP: 0,
    DUPLICATE_EVENT: 0,
  };

  for (const execucao of planejamento.expectedExecutions) {
    const {
      executionId,
      scheduledAt,
      expectedBy,
    } = execucao;

    const scheduledAtMs =
      interpretarTimestamp(scheduledAt);

    const expectedByMs =
      interpretarTimestamp(expectedBy);

    const eventos =
      eventosPorExecucao.get(executionId) ?? [];

    const resultado = {
      executionId,
      scheduledAt,
      expectedBy,
      expectedEvent: execucao.expectedEvent ?? null,
      timestamp: null,
      event: null,
      status: null,
      atrasoMs: null,
    };

    if (eventos.length > 1) {
      resultado.status = "DUPLICATE_EVENT";
    } else if (eventos.length === 0) {
      if (referenciaMs < scheduledAtMs) {
        resultado.status = "SCHEDULED";
      } else if (referenciaMs <= expectedByMs) {
        resultado.status = "PENDING";
      } else {
        resultado.status = "OVERDUE";

        resultado.atrasoMs =
          referenciaMs - expectedByMs;
      }
    } else {
      const evento = eventos[0];

      resultado.event = evento.event;
      resultado.timestamp = evento.timestamp;

      if (evento.timestampMs === null) {
        resultado.status = "INVALID_TIMESTAMP";
      } else if (
        evento.timestampMs < scheduledAtMs
      ) {
        resultado.status = "BEFORE_SCHEDULE";
      } else if (
        evento.timestampMs <= expectedByMs
      ) {
        resultado.status = "ON_TIME";
        resultado.atrasoMs = 0;
      } else {
        resultado.status = "LATE";

        resultado.atrasoMs =
          evento.timestampMs - expectedByMs;
      }
    }

    indicadores[resultado.status]++;

    if (STATUS_PROBLEMATICOS.has(resultado.status)) {
      adicionarProblema(
        problemas,
        "OPERATIONAL",
        resultado.status,
        executionId,
        {
          scheduledAt,
          expectedBy,
          timestamp: resultado.timestamp,
          atrasoMs: resultado.atrasoMs,
        },
      );
    }

    resultados.push(resultado);
  }

  // 6. Contextualização da completude.

  const resultadosPorId = new Map(
    resultados.map((resultado) => [
      resultado.executionId,
      resultado,
    ]),
  );

  for (const problema of completude.problemas) {
    if (problema.tipo === "MISSING_EXECUTION") {
      const resultado = resultadosPorId.get(
        problema.executionId,
      );

      if (
        resultado?.status === "SCHEDULED" ||
        resultado?.status === "PENDING"
      ) {
        continue;
      }
    }

    adicionarProblema(
      problemas,
      "COMPLETENESS",
      problema.tipo,
      problema.executionId,
    );
  }

  // 7. Relatório consolidado.

  return {
    aprovado:
      integridade.integro &&
      temporal.consistente &&
      prazos.aprovado &&
      problemas.length === 0,

    referencia,

    totalEsperadas:
      planejamento.expectedExecutions.length,

    totalRegistrosRecebidos: registros.length,

    totalRegistrosObservados:
      registrosObservados.length,

    totalRegistrosFuturos,

    totalProblemas: problemas.length,

    indicadores,

    integridade,
    completude,
    temporal,
    prazos,

    problemas,
    resultados,
  };
}
