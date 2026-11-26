
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

import {
  validarManifestoAgendamentoReconciliacao,
} from "../src/modules/monitoring/refund-reconciliation.schedule.js";

const EXECUTION_ID =
  "550e8400-e29b-41d4-a716-446655440010";

const SEGUNDO_EXECUTION_ID =
  "550e8400-e29b-41d4-a716-446655440011";

const SCHEDULED_AT =
  "2026-11-26T18:00:00.000Z";

const EXPECTED_BY =
  "2026-11-26T18:30:00.000Z";

function criarExecucao(alteracoes = {}) {
  return {
    executionId: EXECUTION_ID,
    scheduledAt: SCHEDULED_AT,
    expectedBy: EXPECTED_BY,
    ...alteracoes,
  };
}

function criarManifesto(
  expectedExecutions = [criarExecucao()],
) {
  return {
    schemaVersion: 1,
    expectedExecutions,
  };
}

const TIMESTAMPS_INVALIDOS = [
  undefined,
  null,
  "",
  123,
  true,
  {},
  "data-invalida",
  "2026-11-26",
  "2026-11-26T18:00:00Z",
  "2026-11-26T18:00:00.000-03:00",
  "2026-11-26T18:00:00.000+00:00",
  "2026-02-30T18:00:00.000Z",
  "2026-13-26T18:00:00.000Z",
  "2026-11-26T25:00:00.000Z",
  "2026-11-26T18:60:00.000Z",
  "2026-11-26T18:00:60.000Z",
  "2026-11-26T18:00:00.000z",
  "2026-11-26T18:00:00.000Z\n",
];

describe("Estrutura do manifesto de agendamento", () => {
  it("aceita manifesto válido", () => {
    const manifesto = criarManifesto();

    expect(
      validarManifestoAgendamentoReconciliacao(
        manifesto,
      ),
    ).toEqual(manifesto);
  });

  it("aceita manifesto sem execuções esperadas", () => {
    const manifesto = criarManifesto([]);

    expect(
      validarManifestoAgendamentoReconciliacao(
        manifesto,
      ),
    ).toEqual({
      schemaVersion: 1,
      expectedExecutions: [],
    });
  });

  it("aceita múltiplas execuções distintas", () => {
    const manifesto = criarManifesto([
      criarExecucao(),
      criarExecucao({
        executionId: SEGUNDO_EXECUTION_ID,
      }),
    ]);

    const resultado =
      validarManifestoAgendamentoReconciliacao(
        manifesto,
      );

    expect(
      resultado.expectedExecutions,
    ).toHaveLength(2);

    expect(resultado).toEqual(manifesto);
  });

  it.each([
    undefined,
    null,
    "",
    123,
    true,
    [],
    {},
    { schemaVersion: 1 },
    { expectedExecutions: [] },
    {
      schemaVersion: 2,
      expectedExecutions: [],
    },
    {
      schemaVersion: "1",
      expectedExecutions: [],
    },
    {
      schemaVersion: 1,
      expectedExecutions: null,
    },
    {
      schemaVersion: 1,
      expectedExecutions: {},
    },
    {
      schemaVersion: 1,
      expectedExecutions: "",
    },
  ].map((valor) => [valor]))(
    "rejeita manifesto inválido: %j",
    (manifesto) => {
      expect(() =>
        validarManifestoAgendamentoReconciliacao(
          manifesto,
        ),
      ).toThrow(TypeError);
    },
  );

  it.each([
    undefined,
    null,
    "",
    123,
    true,
    [],
  ].map((valor) => [valor]))(
    "rejeita registro de execução inválido: %j",
    (execucao) => {
      expect(() =>
        validarManifestoAgendamentoReconciliacao(
          criarManifesto([execucao]),
        ),
      ).toThrow(TypeError);
    },
  );
});

describe("Identificadores das execuções agendadas", () => {
  it("normaliza identificador em maiúsculas", () => {
    const manifesto = criarManifesto([
      criarExecucao({
        executionId: EXECUTION_ID.toUpperCase(),
      }),
    ]);

    const resultado =
      validarManifestoAgendamentoReconciliacao(
        manifesto,
      );

    expect(
      resultado.expectedExecutions[0].executionId,
    ).toBe(EXECUTION_ID);
  });

  it("rejeita identificadores duplicados", () => {
    const manifesto = criarManifesto([
      criarExecucao(),
      criarExecucao(),
    ]);

    expect(() =>
      validarManifestoAgendamentoReconciliacao(
        manifesto,
      ),
    ).toThrow(/duplicada/i);
  });

  it("rejeita duplicidade após normalização", () => {
    const manifesto = criarManifesto([
      criarExecucao(),
      criarExecucao({
        executionId: EXECUTION_ID.toUpperCase(),
      }),
    ]);

    expect(() =>
      validarManifestoAgendamentoReconciliacao(
        manifesto,
      ),
    ).toThrow(/duplicada/i);
  });

  it.each([
    undefined,
    null,
    "",
    "identificador-invalido",
    123,
    true,
    {},
    [],
    "550e8400-e29b-11d4-a716-446655440010",
    `${EXECUTION_ID}\n`,
  ].map((valor) => [valor]))(
    "rejeita executionId inválido: %j",
    (executionId) => {
      const manifesto = criarManifesto([
        criarExecucao({ executionId }),
      ]);

      expect(() =>
        validarManifestoAgendamentoReconciliacao(
          manifesto,
        ),
      ).toThrow(TypeError);
    },
  );
});

describe("Validação temporal do planejamento", () => {
  it("preserva horários UTC válidos", () => {
    const resultado =
      validarManifestoAgendamentoReconciliacao(
        criarManifesto(),
      );

    expect(
      resultado.expectedExecutions[0].scheduledAt,
    ).toBe(SCHEDULED_AT);

    expect(
      resultado.expectedExecutions[0].expectedBy,
    ).toBe(EXPECTED_BY);
  });

  it("aceita prazo um milissegundo após o agendamento", () => {
    const manifesto = criarManifesto([
      criarExecucao({
        expectedBy:
          "2026-11-26T18:00:00.001Z",
      }),
    ]);

    expect(
      validarManifestoAgendamentoReconciliacao(
        manifesto,
      ),
    ).toEqual(manifesto);
  });

  it("rejeita prazo igual ao agendamento", () => {
    const manifesto = criarManifesto([
      criarExecucao({
        expectedBy: SCHEDULED_AT,
      }),
    ]);

    expect(() =>
      validarManifestoAgendamentoReconciliacao(
        manifesto,
      ),
    ).toThrow(/posterior/i);
  });

  it("rejeita prazo anterior ao agendamento", () => {
    const manifesto = criarManifesto([
      criarExecucao({
        expectedBy:
          "2026-11-26T17:59:59.999Z",
      }),
    ]);

    expect(() =>
      validarManifestoAgendamentoReconciliacao(
        manifesto,
      ),
    ).toThrow(/posterior/i);
  });

  it("aceita data válida de ano bissexto", () => {
    const manifesto = criarManifesto([
      criarExecucao({
        scheduledAt:
          "2028-02-29T18:00:00.000Z",
        expectedBy:
          "2028-02-29T18:30:00.000Z",
      }),
    ]);

    expect(
      validarManifestoAgendamentoReconciliacao(
        manifesto,
      ),
    ).toEqual(manifesto);
  });

  it.each(
    TIMESTAMPS_INVALIDOS.map((valor) => [valor]),
  )(
    "rejeita scheduledAt inválido: %j",
    (scheduledAt) => {
      const manifesto = criarManifesto([
        criarExecucao({ scheduledAt }),
      ]);

      expect(() =>
        validarManifestoAgendamentoReconciliacao(
          manifesto,
        ),
      ).toThrow(TypeError);
    },
  );

  it.each(
    TIMESTAMPS_INVALIDOS.map((valor) => [valor]),
  )(
    "rejeita expectedBy inválido: %j",
    (expectedBy) => {
      const manifesto = criarManifesto([
        criarExecucao({ expectedBy }),
      ]);

      expect(() =>
        validarManifestoAgendamentoReconciliacao(
          manifesto,
        ),
      ).toThrow(TypeError);
    },
  );
});

describe("Eventos esperados do planejamento", () => {
  it("aceita execução sem evento esperado", () => {
    const resultado =
      validarManifestoAgendamentoReconciliacao(
        criarManifesto(),
      );

    expect(
      resultado.expectedExecutions[0],
    ).not.toHaveProperty("expectedEvent");
  });

  it.each([
    "REFUND_RECONCILIATION_COMPLETED",
    "REFUND_RECONCILIATION_SKIPPED_LOCKED",
    "REFUND_RECONCILIATION_FAILED",
  ])(
    "aceita evento esperado válido: %s",
    (expectedEvent) => {
      const manifesto = criarManifesto([
        criarExecucao({ expectedEvent }),
      ]);

      const resultado =
        validarManifestoAgendamentoReconciliacao(
          manifesto,
        );

      expect(
        resultado.expectedExecutions[0].expectedEvent,
      ).toBe(expectedEvent);
    },
  );

  it.each([
    null,
    "",
    "UNKNOWN",
    "SUCCESS",
    "REFUND_RECONCILIATION_STARTED",
    123,
    true,
    {},
    [],
  ].map((valor) => [valor]))(
    "rejeita evento esperado inválido: %j",
    (expectedEvent) => {
      const manifesto = criarManifesto([
        criarExecucao({ expectedEvent }),
      ]);

      expect(() =>
        validarManifestoAgendamentoReconciliacao(
          manifesto,
        ),
      ).toThrow(TypeError);
    },
  );
});

describe("Imutabilidade e normalização do manifesto", () => {
  it("não modifica o manifesto original", () => {
    const manifesto = criarManifesto([
      criarExecucao({
        executionId: EXECUTION_ID.toUpperCase(),
      }),
    ]);

    const copiaOriginal =
      structuredClone(manifesto);

    validarManifestoAgendamentoReconciliacao(
      manifesto,
    );

    expect(manifesto).toEqual(copiaOriginal);
  });

  it("retorna novas referências de objetos e arrays", () => {
    const manifesto = criarManifesto();

    const resultado =
      validarManifestoAgendamentoReconciliacao(
        manifesto,
      );

    expect(resultado).not.toBe(manifesto);

    expect(
      resultado.expectedExecutions,
    ).not.toBe(manifesto.expectedExecutions);

    expect(
      resultado.expectedExecutions[0],
    ).not.toBe(manifesto.expectedExecutions[0]);
  });

  it("aceita manifesto original congelado", () => {
    const execucao = Object.freeze(
      criarExecucao(),
    );

    const expectedExecutions =
      Object.freeze([execucao]);

    const manifesto = Object.freeze({
      schemaVersion: 1,
      expectedExecutions,
    });

    expect(
      validarManifestoAgendamentoReconciliacao(
        manifesto,
      ),
    ).toEqual(manifesto);
  });

  it("remove campos desconhecidos do manifesto", () => {
    const manifesto = {
      ...criarManifesto(),
      campoDesconhecido: "ignorar",
    };

    const resultado =
      validarManifestoAgendamentoReconciliacao(
        manifesto,
      );

    expect(resultado).toEqual(
      criarManifesto(),
    );
  });

  it("remove campos desconhecidos das execuções", () => {
    const manifesto = criarManifesto([
      criarExecucao({
        campoDesconhecido: "ignorar",
        autorizado: true,
      }),
    ]);

    const resultado =
      validarManifestoAgendamentoReconciliacao(
        manifesto,
      );

    expect(
      resultado.expectedExecutions[0],
    ).toEqual(criarExecucao());
  });

  it("preserva a ordem das execuções fornecidas", () => {
    const manifesto = criarManifesto([
      criarExecucao({
        executionId: SEGUNDO_EXECUTION_ID,
      }),
      criarExecucao(),
    ]);

    const resultado =
      validarManifestoAgendamentoReconciliacao(
        manifesto,
      );

    expect(
      resultado.expectedExecutions.map(
        (execucao) => execucao.executionId,
      ),
    ).toEqual([
      SEGUNDO_EXECUTION_ID,
      EXECUTION_ID,
    ]);
  });

  it("produz resultado estável após nova validação", () => {
    const primeiro =
      validarManifestoAgendamentoReconciliacao(
        criarManifesto(),
      );

    const segundo =
      validarManifestoAgendamentoReconciliacao(
        primeiro,
      );

    expect(segundo).toEqual(primeiro);
  });
});

describe("Compatibilidade com o manifesto de planejamento", () => {
  it("valida a fixture de execuções agendadas", () => {
    const caminho = new URL(
      "./fixtures/refund-reconciliation.scheduled-executions.json",
      import.meta.url,
    );

    const manifesto = JSON.parse(
      readFileSync(caminho, "utf8"),
    );

    const resultado =
      validarManifestoAgendamentoReconciliacao(
        manifesto,
      );

    expect(resultado.schemaVersion).toBe(1);

    expect(
      resultado.expectedExecutions,
    ).toHaveLength(4);

    expect(resultado).toEqual(manifesto);
  });

  it("rejeita manifesto antigo sem horário de agendamento", () => {
    const manifesto = criarManifesto([
      {
        executionId: EXECUTION_ID,
        expectedBy: EXPECTED_BY,
      },
    ]);

    expect(() =>
      validarManifestoAgendamentoReconciliacao(
        manifesto,
      ),
    ).toThrow(TypeError);
  });
});
