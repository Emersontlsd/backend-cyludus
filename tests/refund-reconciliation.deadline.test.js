
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

import {
  analisarPrazosReconciliacao,
} from "../src/modules/monitoring/refund-reconciliation.deadline.js";

const ID1 = "550e8400-e29b-41d4-a716-446655440000";
const ID2 = "550e8400-e29b-41d4-a716-446655440001";

const COMPLETED = "REFUND_RECONCILIATION_COMPLETED";
const SKIPPED = "REFUND_RECONCILIATION_SKIPPED_LOCKED";
const FAILED = "REFUND_RECONCILIATION_FAILED";

const PRAZO = "2026-11-24T18:00:00.000Z";
const REFERENCIA = "2026-11-24T21:00:00.000Z";

function criarManifesto(alteracoes = {}) {
  return {
    schemaVersion: 1,
    expectedExecutions: [
      {
        executionId: ID1,
        expectedEvent: COMPLETED,
        expectedBy: PRAZO,
        ...alteracoes,
      },
    ],
  };
}

function criarEvento(alteracoes = {}) {
  return {
    executionId: ID1,
    event: COMPLETED,
    timestamp: "2026-11-24T17:45:00.000Z",
    status: "SUCCESS",
    exitCode: 0,
    ...alteracoes,
  };
}

function analisar(
  manifesto = criarManifesto(),
  registros = [],
  referencia = REFERENCIA,
) {
  return analisarPrazosReconciliacao(
    manifesto,
    registros,
    { referencia },
  );
}

describe("Monitoramento de prazos da reconciliação", () => {
  describe("Classificações operacionais", () => {
    it("classifica evento dentro do prazo como ON_TIME", () => {
      const resultado = analisar(
        criarManifesto(),
        [criarEvento()],
      );

      expect(resultado.aprovado).toBe(true);
      expect(resultado.totalProblemas).toBe(0);
      expect(resultado.indicadores.ON_TIME).toBe(1);

      expect(resultado.resultados[0]).toEqual({
        executionId: ID1,
        expectedBy: PRAZO,
        timestamp: "2026-11-24T17:45:00.000Z",
        status: "ON_TIME",
        atrasoMs: 0,
      });
    });

    it("classifica evento atrasado como LATE", () => {
      const resultado = analisar(
        criarManifesto(),
        [
          criarEvento({
            timestamp: "2026-11-24T18:30:00.000Z",
          }),
        ],
      );

      expect(resultado.aprovado).toBe(false);
      expect(resultado.totalProblemas).toBe(1);
      expect(resultado.indicadores.LATE).toBe(1);
      expect(resultado.resultados[0].status).toBe("LATE");
      expect(resultado.resultados[0].atrasoMs).toBe(1800000);
    });

    it("classifica execução pendente como PENDING", () => {
      const resultado = analisar(
        criarManifesto({
          expectedBy: "2026-11-24T22:00:00.000Z",
        }),
      );

      expect(resultado.aprovado).toBe(true);
      expect(resultado.indicadores.PENDING).toBe(1);
      expect(resultado.resultados[0].status).toBe("PENDING");
      expect(resultado.resultados[0].atrasoMs).toBeNull();
    });

    it("classifica execução vencida como OVERDUE", () => {
      const resultado = analisar();

      expect(resultado.aprovado).toBe(false);
      expect(resultado.indicadores.OVERDUE).toBe(1);
      expect(resultado.resultados[0].status).toBe("OVERDUE");
      expect(resultado.resultados[0].atrasoMs).toBe(10800000);
    });

    it("classifica timestamp inválido como INVALID_TIMESTAMP", () => {
      const resultado = analisar(
        criarManifesto(),
        [criarEvento({ timestamp: "invalido" })],
      );

      expect(resultado.aprovado).toBe(false);
      expect(resultado.indicadores.INVALID_TIMESTAMP).toBe(1);
      expect(resultado.resultados[0].status).toBe(
        "INVALID_TIMESTAMP",
      );
    });

    it("classifica execução sem prazo como NO_DEADLINE", () => {
      const resultado = analisar(
        criarManifesto({ expectedBy: undefined }),
      );

      expect(resultado.aprovado).toBe(true);
      expect(resultado.totalProblemas).toBe(0);
      expect(resultado.indicadores.NO_DEADLINE).toBe(1);

      expect(resultado.resultados[0]).toEqual({
        executionId: ID1,
        expectedBy: null,
        timestamp: null,
        status: "NO_DEADLINE",
        atrasoMs: null,
      });
    });

    it("detecta eventos finais duplicados", () => {
      const resultado = analisar(
        criarManifesto(),
        [criarEvento(), criarEvento()],
      );

      expect(resultado.aprovado).toBe(false);
      expect(resultado.totalProblemas).toBe(1);
      expect(resultado.indicadores.DUPLICATE_EVENT).toBe(1);
      expect(resultado.resultados[0].status).toBe(
        "DUPLICATE_EVENT",
      );
    });
  });

  describe("Limites temporais", () => {
    it("aceita evento exatamente no prazo", () => {
      const resultado = analisar(
        criarManifesto(),
        [criarEvento({ timestamp: PRAZO })],
      );

      expect(resultado.resultados[0].status).toBe("ON_TIME");
      expect(resultado.resultados[0].atrasoMs).toBe(0);
    });

    it("detecta atraso de um milissegundo", () => {
      const resultado = analisar(
        criarManifesto(),
        [
          criarEvento({
            timestamp: "2026-11-24T18:00:00.001Z",
          }),
        ],
      );

      expect(resultado.resultados[0].status).toBe("LATE");
      expect(resultado.resultados[0].atrasoMs).toBe(1);
    });

    it("mantém execução pendente exatamente no prazo", () => {
      const resultado = analisar(
        criarManifesto(),
        [],
        PRAZO,
      );

      expect(resultado.resultados[0].status).toBe("PENDING");
    });

    it("detecta vencimento de um milissegundo", () => {
      const resultado = analisar(
        criarManifesto(),
        [],
        "2026-11-24T18:00:00.001Z",
      );

      expect(resultado.resultados[0].status).toBe("OVERDUE");
      expect(resultado.resultados[0].atrasoMs).toBe(1);
    });

    it("aceita evento exatamente na referência", () => {
      const resultado = analisar(
        criarManifesto(),
        [criarEvento({ timestamp: REFERENCIA })],
      );

      expect(resultado.resultados[0].status).toBe("LATE");
      expect(resultado.resultados[0].atrasoMs).toBe(10800000);
    });
  });

  describe("Validação de timestamps", () => {
    it.each([
      undefined,
      "2026-11-24T17:45:00",
      "2026-11-24T17:45:00+00:00",
      "2026-02-30T17:45:00.000Z",
    ])("rejeita timestamp de evento inválido: %s", (timestamp) => {
      const resultado = analisar(
        criarManifesto(),
        [criarEvento({ timestamp })],
      );

      expect(resultado.aprovado).toBe(false);
      expect(resultado.resultados[0].status).toBe(
        "INVALID_TIMESTAMP",
      );
    });
  });

  describe("Validação do manifesto e parâmetros", () => {
    it("rejeita manifesto inválido", () => {
      expect(() => analisar({})).toThrow(TypeError);
    });

    it("rejeita versão de schema desconhecida", () => {
      const manifesto = criarManifesto();
      manifesto.schemaVersion = 2;

      expect(() => analisar(manifesto)).toThrow(TypeError);
    });

    it("rejeita identificador inválido", () => {
      expect(() =>
        analisar(
          criarManifesto({ executionId: "invalido" }),
        ),
      ).toThrow(TypeError);
    });

    it("rejeita evento esperado desconhecido", () => {
      expect(() =>
        analisar(
          criarManifesto({ expectedEvent: "OUTRO_EVENTO" }),
        ),
      ).toThrow(TypeError);
    });

    it("rejeita prazo inválido", () => {
      expect(() =>
        analisar(
          criarManifesto({ expectedBy: "invalido" }),
        ),
      ).toThrow(TypeError);
    });

    it("rejeita execuções duplicadas no manifesto", () => {
      const manifesto = criarManifesto();

      manifesto.expectedExecutions.push({
        ...manifesto.expectedExecutions[0],
        executionId: ID1.toUpperCase(),
      });

      expect(() => analisar(manifesto)).toThrow(TypeError);
    });

    it("rejeita referência inválida", () => {
      expect(() =>
        analisar(criarManifesto(), [], "invalida"),
      ).toThrow(TypeError);
    });

    it("rejeita registros que não sejam array", () => {
      expect(() =>
        analisar(criarManifesto(), null),
      ).toThrow(TypeError);
    });
  });

  describe("Filtragem de registros", () => {
    it("ignora alertas como evidência de execução", () => {
      const resultado = analisar(
        criarManifesto(),
        [
          criarEvento({
            source: "refund-reconciliation",
          }),
        ],
      );

      expect(resultado.resultados[0].status).toBe("OVERDUE");
    });

    it("ignora eventos de execuções não esperadas", () => {
      const resultado = analisar(
        criarManifesto(),
        [criarEvento({ executionId: ID2 })],
      );

      expect(resultado.resultados[0].status).toBe("OVERDUE");
    });

    it("ignora registros inválidos e eventos desconhecidos", () => {
      const resultado = analisar(
        criarManifesto(),
        [
          null,
          "registro-invalido",
          [],
          criarEvento({ event: "OUTRO_EVENTO" }),
          criarEvento({ executionId: "invalido" }),
        ],
      );

      expect(resultado.resultados[0].status).toBe("OVERDUE");
    });

    it("ignora eventos posteriores à referência", () => {
      const resultado = analisar(
        criarManifesto(),
        [
          criarEvento({
            timestamp: "2026-11-24T21:00:00.001Z",
          }),
        ],
      );

      expect(resultado.resultados[0].status).toBe("OVERDUE");
    });

    it("normaliza identificadores em maiúsculas", () => {
      const resultado = analisar(
        criarManifesto(),
        [criarEvento({ executionId: ID1.toUpperCase() })],
      );

      expect(resultado.resultados[0].executionId).toBe(ID1);
      expect(resultado.resultados[0].status).toBe("ON_TIME");
    });

    it.each([SKIPPED, FAILED])(
      "considera evento terminal %s",
      (event) => {
        const resultado = analisar(
          criarManifesto({ expectedEvent: event }),
          [criarEvento({ event })],
        );

        expect(resultado.resultados[0].status).toBe("ON_TIME");
      },
    );
  });

  describe("Indicadores e aprovação", () => {
    it("retorna indicadores zerados para manifesto vazio", () => {
      const resultado = analisar({
        schemaVersion: 1,
        expectedExecutions: [],
      });

      expect(resultado.aprovado).toBe(true);
      expect(resultado.totalEsperadas).toBe(0);
      expect(resultado.totalProblemas).toBe(0);
      expect(resultado.resultados).toEqual([]);

      expect(
        Object.values(resultado.indicadores).every(
          (valor) => valor === 0,
        ),
      ).toBe(true);
    });

    it("consolida corretamente o manifesto de prazos", () => {
      const manifesto = JSON.parse(
        readFileSync(
          new URL(
            "./fixtures/refund-reconciliation.expected-deadlines.json",
            import.meta.url,
          ),
          "utf8",
        ),
      );

      const resultado = analisar(manifesto, [
        criarEvento(),
        criarEvento({
          executionId: ID2,
          event: SKIPPED,
          timestamp: "2026-11-24T19:30:00.000Z",
        }),
      ]);

      expect(resultado.aprovado).toBe(false);
      expect(resultado.referencia).toBe(REFERENCIA);
      expect(resultado.totalEsperadas).toBe(5);
      expect(resultado.totalProblemas).toBe(2);

      expect(resultado.indicadores).toEqual({
        ON_TIME: 1,
        LATE: 1,
        PENDING: 1,
        OVERDUE: 1,
        INVALID_TIMESTAMP: 0,
        NO_DEADLINE: 1,
        DUPLICATE_EVENT: 0,
      });

      expect(resultado.resultados).toHaveLength(5);

      expect(resultado.resultados[4]).toEqual({
        executionId: "550e8400-e29b-41d4-a716-446655440004",
        expectedBy: null,
        timestamp: null,
        status: "NO_DEADLINE",
        atrasoMs: null,
      });
    });

    it("não contabiliza pendências e ausência de prazo como problemas", () => {
      const manifesto = {
        schemaVersion: 1,
        expectedExecutions: [
          {
            executionId: ID1,
            expectedBy: "2026-11-24T22:00:00.000Z",
          },
          {
            executionId: ID2,
          },
        ],
      };

      const resultado = analisar(manifesto);

      expect(resultado.aprovado).toBe(true);
      expect(resultado.totalProblemas).toBe(0);
      expect(resultado.indicadores.PENDING).toBe(1);
      expect(resultado.indicadores.NO_DEADLINE).toBe(1);
    });
  });
});
