import { randomUUID } from "node:crypto";

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validarExecutionId(valor) {
  return (
    typeof valor === "string" &&
    valor.length === 36 &&
    UUID_V4.test(valor)
  );
}

export function normalizarExecutionId(valor) {
  if (!validarExecutionId(valor)) {
    throw new TypeError(
      "O executionId deve ser um UUID v4 válido.",
    );
  }

  return valor.toLowerCase();
}

export function resolverExecutionId(valor) {
  if (valor === undefined) {
    return randomUUID();
  }

  return normalizarExecutionId(valor);
}