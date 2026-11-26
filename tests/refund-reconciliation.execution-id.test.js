
import { describe, it, expect } from "vitest";

import {
  validarExecutionId,
  normalizarExecutionId,
  resolverExecutionId,
} from "../src/modules/monitoring/refund-reconciliation.execution-id.js";

const EXECUTION_ID =
  "550e8400-e29b-41d4-a716-446655440010";

const IDENTIFICADORES_INVALIDOS = [
  undefined,
  null,
  "",
  " ",
  "identificador-invalido",
  123,
  true,
  false,
  {},
  [],
  "550e8400-e29b-11d4-a716-446655440010",
  "550e8400-e29b-31d4-a716-446655440010",
  "550e8400-e29b-51d4-a716-446655440010",
  "550e8400-e29b-71d4-a716-446655440010",
  "550e8400-e29b-41d4-7716-446655440010",
  "550e8400-e29b-41d4-c716-446655440010",
  "550e8400-e29b-41d4-a716-44665544001",
  "550e8400-e29b-41d4-a716-4466554400100",
  ` ${EXECUTION_ID}`,
  `${EXECUTION_ID} `,
  `${EXECUTION_ID}\n`,
  `${EXECUTION_ID}\r\n`,
  `{${EXECUTION_ID}}`,
  `urn:uuid:${EXECUTION_ID}`,
];

describe("Validação de identificadores da reconciliação", () => {
  it("aceita UUID v4 válido", () => {
    expect(
      validarExecutionId(EXECUTION_ID),
    ).toBe(true);
  });

  it("aceita UUID v4 em maiúsculas", () => {
    expect(
      validarExecutionId(
        EXECUTION_ID.toUpperCase(),
      ),
    ).toBe(true);
  });

  it.each(["8", "9", "a", "b"])(
    "aceita variante UUID válida: %s",
    (variante) => {
      const executionId =
        `550e8400-e29b-41d4-${variante}716-446655440010`;

      expect(
        validarExecutionId(executionId),
      ).toBe(true);
    },
  );

  it.each(IDENTIFICADORES_INVALIDOS.map((valor) => [valor]))(
    "rejeita identificador inválido: %j",
    (valor) => {
      expect(
        validarExecutionId(valor),
      ).toBe(false);
    },
  );
});

describe("Normalização de identificadores da reconciliação", () => {
  it("preserva UUID já normalizado", () => {
    expect(
      normalizarExecutionId(EXECUTION_ID),
    ).toBe(EXECUTION_ID);
  });

  it("normaliza UUID em maiúsculas", () => {
    expect(
      normalizarExecutionId(
        EXECUTION_ID.toUpperCase(),
      ),
    ).toBe(EXECUTION_ID);
  });

  it("normaliza UUID com letras em formatos mistos", () => {
    const executionId =
      "550E8400-e29B-41D4-A716-446655440010";

    expect(
      normalizarExecutionId(executionId),
    ).toBe(EXECUTION_ID);
  });

  it.each(IDENTIFICADORES_INVALIDOS.map((valor) => [valor]))(
    "lança TypeError para identificador inválido: %j",
    (valor) => {
      expect(() =>
        normalizarExecutionId(valor),
      ).toThrow(TypeError);
    },
  );
});

describe("Resolução de identificadores da reconciliação", () => {
  it("gera UUID v4 quando nenhum valor é fornecido", () => {
    const executionId =
      resolverExecutionId();

    expect(
      validarExecutionId(executionId),
    ).toBe(true);
  });

  it("gera UUID v4 quando recebe undefined explicitamente", () => {
    const executionId =
      resolverExecutionId(undefined);

    expect(
      validarExecutionId(executionId),
    ).toBe(true);
  });

  it("gera identificadores distintos em chamadas consecutivas", () => {
    const primeiro =
      resolverExecutionId();

    const segundo =
      resolverExecutionId();

    expect(primeiro).not.toBe(segundo);
  });

  it("gera identificadores válidos e distintos em uma amostra", () => {
    const identificadores = Array.from(
      { length: 100 },
      () => resolverExecutionId(),
    );

    expect(
      identificadores.every(validarExecutionId),
    ).toBe(true);

    expect(
      new Set(identificadores).size,
    ).toBe(100);
  });

  it("preserva identificador externo válido", () => {
    expect(
      resolverExecutionId(EXECUTION_ID),
    ).toBe(EXECUTION_ID);
  });

  it("normaliza identificador externo em maiúsculas", () => {
    expect(
      resolverExecutionId(
        EXECUTION_ID.toUpperCase(),
      ),
    ).toBe(EXECUTION_ID);
  });

  it("preserva o mesmo identificador quando fornecido repetidamente", () => {
    const primeiro =
      resolverExecutionId(EXECUTION_ID);

    const segundo =
      resolverExecutionId(EXECUTION_ID);

    expect(primeiro).toBe(EXECUTION_ID);
    expect(segundo).toBe(EXECUTION_ID);
  });

  it.each(
    IDENTIFICADORES_INVALIDOS
      .filter((valor) => valor !== undefined)
      .map((valor) => [valor]),
  )(
    "não substitui identificador inválido por UUID automático: %j",
    (valor) => {
      expect(() =>
        resolverExecutionId(valor),
      ).toThrow(TypeError);
    },
  );
});
