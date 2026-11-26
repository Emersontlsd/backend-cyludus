import {
  normalizarExecutionId,
} from "./refund-reconciliation.execution-id.js";

const EVENTOS_VALIDOS = new Set([
  "REFUND_RECONCILIATION_COMPLETED",
  "REFUND_RECONCILIATION_SKIPPED_LOCKED",
  "REFUND_RECONCILIATION_FAILED",
]);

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

export function validarManifestoAgendamentoReconciliacao(
  manifesto,
) {
  if (
    !objetoValido(manifesto) ||
    manifesto.schemaVersion !== 1 ||
    !Array.isArray(manifesto.expectedExecutions)
  ) {
    throw new TypeError(
      "Manifesto de agendamento inválido.",
    );
  }

  const identificadores = new Set();
  const expectedExecutions = [];

  for (const execucao of manifesto.expectedExecutions) {
    if (!objetoValido(execucao)) {
      throw new TypeError(
        "Execução agendada inválida.",
      );
    }

    const executionId = normalizarExecutionId(
      execucao.executionId,
    );

    if (identificadores.has(executionId)) {
      throw new TypeError(
        `Execução duplicada no manifesto: ${executionId}`,
      );
    }

    const scheduledAtMs = interpretarTimestamp(
      execucao.scheduledAt,
    );

    const expectedByMs = interpretarTimestamp(
      execucao.expectedBy,
    );

    if (scheduledAtMs === null) {
      throw new TypeError(
        `Horário de agendamento inválido: ${executionId}`,
      );
    }

    if (expectedByMs === null) {
      throw new TypeError(
        `Prazo de execução inválido: ${executionId}`,
      );
    }

    if (expectedByMs <= scheduledAtMs) {
      throw new TypeError(
        `O prazo deve ser posterior ao agendamento: ${executionId}`,
      );
    }

    if (
      execucao.expectedEvent !== undefined &&
      !EVENTOS_VALIDOS.has(execucao.expectedEvent)
    ) {
      throw new TypeError(
        `Evento esperado inválido: ${executionId}`,
      );
    }

    identificadores.add(executionId);

    expectedExecutions.push({
      executionId,
      scheduledAt: execucao.scheduledAt,
      expectedBy: execucao.expectedBy,

      ...(execucao.expectedEvent !== undefined
        ? { expectedEvent: execucao.expectedEvent }
        : {}),
    });
  }

  return {
    schemaVersion: 1,
    expectedExecutions,
  };
}