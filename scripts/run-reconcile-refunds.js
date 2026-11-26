import "dotenv/config";

import {
  validarExecutionId,
  normalizarExecutionId,
} from "../src/modules/monitoring/refund-reconciliation.execution-id.js";

if (process.env.ENABLE_REFUND_RECONCILIATION !== "true") {
  console.error(
    "Reconciliação desativada. Defina ENABLE_REFUND_RECONCILIATION=true para autorizar a execução.",
  );

  process.exitCode = 1;
} else {
  const executionId = process.env.REFUND_RECONCILIATION_EXECUTION_ID;

  if (executionId !== undefined && !validarExecutionId(executionId)) {
    console.error(
      "Identificador de execução inválido. Informe um UUID v4 válido.",
    );

    process.exitCode = 1;
  } else {
    const { iniciarReconciliacao } = await import("./reconcile-refunds.js");

    if (executionId === undefined) {
      process.exitCode = await iniciarReconciliacao();
    } else {
      process.exitCode = await iniciarReconciliacao({
        executionId: normalizarExecutionId(executionId),
      });
    }
  }
}
