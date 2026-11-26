
import { describe, it, expect } from "vitest";

import { readFileSync } from "node:fs";

import {
  analisarOperacaoReconciliacao,
} from "../src/modules/monitoring/refund-reconciliation.operational.js";

import {
  criarAlertaReconciliacao,
} from "../src/modules/monitoring/refund-reconciliation.alert.js";

const EXECUTION_ID =
  "550e8400-e29b-41d4-a716-446655440010";

const EXECUTION_ID_INESPERADO =
  "550e8400-e29b-41d4-a716-446655440099";

const AGENDAMENTO = "2026-11-26T18:00:00.000Z";
const PRAZO = "2026-11-26T18:30:00.000Z";
const REFERENCIA = "2026-11-26T18:45:00.000Z";

const COMPLETED = "REFUND_RECONCILIATION_COMPLETED";
const SKIPPED = "REFUND_RECONCILIATION_SKIPPED_LOCKED";
const FAILED = "REFUND_RECONCILIATION_FAILED";

function criarManifesto(alteracoes = {}) {
  return {
    schemaVersion: 1,
    expectedExecutions: [
      {
        executionId: EXECUTION_ID,
        scheduledAt: AGENDAMENTO,
        expectedBy: PRAZO,
        ...alteracoes,
      },
    ],
  };
}

function criarEvento(alteracoes = {}) {
  return {
    executionId: EXECUTION_ID,
    event: COMPLETED,
    status: "SUCCESS",
    exitCode: 0,
    timestamp: "2026-11-26T18:20:00.000Z",
    ...alteracoes,
  };
}

function criarRegistros(alteracoes = {}) {
  const evento = criarEvento(alteracoes);

  return [
    evento,
    criarAlertaReconciliacao(evento),
  ];
}

function analisar(
  registros = [],
  referencia = REFERENCIA,
  manifesto = criarManifesto(),
) {
  return analisarOperacaoReconciliacao(
    manifesto,
    registros,
    { referencia },
  );
}

function possuiProblema(resultado, tipo, origem) {
  return resultado.problemas.some(
    (problema) =>
      problema.tipo === tipo &&
      (
        origem === undefined ||
        problema.origem === origem
      ),
  );
}

describe("Analisador operacional da reconciliação", () => {
  describe("Execuções sem evento terminal", () => {
    it.each([
      [
        "2026-11-26T17:00:00.000Z",
        "SCHEDULED",
        true,
        null,
      ],
      [
        "2026-11-26T17:59:59.999Z",
        "SCHEDULED",
        true,
        null,
      ],
      [
        AGENDAMENTO,
        "PENDING",
        true,
        null,
      ],
      [
        "2026-11-26T18:15:00.000Z",
        "PENDING",
        true,
        null,
      ],
      [
        PRAZO,
        "PENDING",
        true,
        null,
      ],
      [
        "2026-11-26T18:30:00.001Z",
        "OVERDUE",
        false,
        1,
      ],
      [
        REFERENCIA,
        "OVERDUE",
        false,
        900000,
      ],
    ])(
      "classifica referência %s como %s",
      (referencia, status, aprovado, atrasoMs) => {
        const resultado = analisar([], referencia);

        expect(resultado.aprovado).toBe(aprovado);

        expect(resultado.indicadores[status]).toBe(1);

        expect(resultado.resultados[0]).toMatchObject({
          executionId: EXECUTION_ID,
          scheduledAt: AGENDAMENTO,
          expectedBy: PRAZO,
          expectedEvent: null,
          timestamp: null,
          event: null,
          status,
          atrasoMs,
        });

        expect(resultado.completude.completo).toBe(false);

        if (aprovado) {
          expect(resultado.totalProblemas).toBe(0);

          expect(
            possuiProblema(
              resultado,
              "MISSING_EXECUTION",
              "COMPLETENESS",
            ),
          ).toBe(false);
        } else {
          expect(
            possuiProblema(
              resultado,
              "OVERDUE",
              "OPERATIONAL",
            ),
          ).toBe(true);

          expect(
            possuiProblema(
              resultado,
              "MISSING_EXECUTION",
              "COMPLETENESS",
            ),
          ).toBe(true);
        }
      },
    );
  });

  describe("Execuções com evento terminal", () => {
    it.each([
      [
        "2026-11-26T17:59:59.999Z",
        "BEFORE_SCHEDULE",
        false,
        null,
      ],
      [
        AGENDAMENTO,
        "ON_TIME",
        true,
        0,
      ],
      [
        "2026-11-26T18:20:00.000Z",
        "ON_TIME",
        true,
        0,
      ],
      [
        PRAZO,
        "ON_TIME",
        true,
        0,
      ],
      [
        "2026-11-26T18:30:00.001Z",
        "LATE",
        false,
        1,
      ],
      [
        "2026-11-26T18:40:00.000Z",
        "LATE",
        false,
        600000,
      ],
    ])(
      "classifica evento em %s como %s",
      (timestamp, status, aprovado, atrasoMs) => {
        const resultado = analisar(
          criarRegistros({ timestamp }),
        );

        expect(resultado.aprovado).toBe(aprovado);

        expect(resultado.indicadores[status]).toBe(1);

        expect(resultado.resultados[0]).toMatchObject({
          executionId: EXECUTION_ID,
          timestamp,
          event: COMPLETED,
          status,
          atrasoMs,
        });

        expect(resultado.integridade.integro).toBe(true);
        expect(resultado.completude.completo).toBe(true);
        expect(resultado.temporal.consistente).toBe(true);

        if (!aprovado) {
          expect(
            possuiProblema(
              resultado,
              status,
              "OPERATIONAL",
            ),
          ).toBe(true);
        }
      },
    );

    it("preserva o diagnóstico de prazo em evento antecipado", () => {
      const resultado = analisar(
        criarRegistros({
          timestamp: "2026-11-26T17:45:00.000Z",
        }),
      );

      expect(resultado.aprovado).toBe(false);

      expect(resultado.indicadores.BEFORE_SCHEDULE).toBe(1);

      expect(resultado.prazos.aprovado).toBe(true);

      expect(resultado.prazos.indicadores.ON_TIME).toBe(1);
    });
  });

  describe("Resultado terminal e pontualidade", () => {
    it.each([
      [COMPLETED, "SUCCESS", 0],
      [SKIPPED, "SKIPPED", 0],
      [FAILED, "FAILED", 1],
    ])(
      "preserva o evento terminal %s dentro do prazo",
      (event, status, exitCode) => {
        const resultado = analisar(
          criarRegistros({
            event,
            status,
            exitCode,
          }),
        );

        expect(resultado.aprovado).toBe(true);

        expect(resultado.resultados[0]).toMatchObject({
          event,
          status: "ON_TIME",
          atrasoMs: 0,
        });

        expect(resultado.integridade.integro).toBe(true);
      },
    );

    it("aprova quando o evento corresponde ao esperado", () => {
      const resultado = analisar(
        criarRegistros(),
        REFERENCIA,
        criarManifesto({
          expectedEvent: COMPLETED,
        }),
      );

      expect(resultado.aprovado).toBe(true);

      expect(resultado.resultados[0].expectedEvent)
        .toBe(COMPLETED);
    });

    it("reprova evento diferente do esperado mesmo pontual", () => {
      const resultado = analisar(
        criarRegistros(),
        REFERENCIA,
        criarManifesto({
          expectedEvent: FAILED,
        }),
      );

      expect(resultado.aprovado).toBe(false);

      expect(resultado.indicadores.ON_TIME).toBe(1);

      expect(
        possuiProblema(
          resultado,
          "UNEXPECTED_EVENT",
          "COMPLETENESS",
        ),
      ).toBe(true);
    });
  });

  describe("Recorte temporal retrospectivo", () => {
    it("exclui evento e alerta posteriores à referência", () => {
      const resultado = analisar(
        criarRegistros(),
        "2026-11-26T18:10:00.000Z",
      );

      expect(resultado.aprovado).toBe(true);

      expect(resultado.totalRegistrosRecebidos).toBe(2);
      expect(resultado.totalRegistrosObservados).toBe(0);
      expect(resultado.totalRegistrosFuturos).toBe(2);

      expect(resultado.indicadores.PENDING).toBe(1);

      expect(resultado.integridade.totalEventos).toBe(0);
      expect(resultado.integridade.totalAlertas).toBe(0);
    });

    it("inclui registros exatamente na referência", () => {
      const resultado = analisar(
        criarRegistros(),
        "2026-11-26T18:20:00.000Z",
      );

      expect(resultado.aprovado).toBe(true);

      expect(resultado.totalRegistrosObservados).toBe(2);
      expect(resultado.totalRegistrosFuturos).toBe(0);
      expect(resultado.indicadores.ON_TIME).toBe(1);
    });

    it("não permite que evento futuro elimine atraso observado", () => {
      const resultado = analisar(
        criarRegistros({
          timestamp: "2026-11-26T19:00:00.000Z",
        }),
      );

      expect(resultado.aprovado).toBe(false);
      expect(resultado.indicadores.OVERDUE).toBe(1);
      expect(resultado.totalRegistrosFuturos).toBe(2);
    });

    it("identifica alerta ausente quando ainda não é observável", () => {
      const [evento, alerta] = criarRegistros();

      const resultado = analisar([
        evento,
        {
          ...alerta,
          timestamp: "2026-11-26T19:00:00.000Z",
        },
      ]);

      expect(resultado.aprovado).toBe(false);
      expect(resultado.totalRegistrosObservados).toBe(1);
      expect(resultado.totalRegistrosFuturos).toBe(1);

      expect(
        possuiProblema(
          resultado,
          "MISSING_ALERT",
          "INTEGRITY",
        ),
      ).toBe(true);
    });

    it("ignora duplicidade posterior à referência", () => {
      const resultado = analisar([
        ...criarRegistros(),
        ...criarRegistros({
          timestamp: "2026-11-26T19:00:00.000Z",
        }),
      ]);

      expect(resultado.aprovado).toBe(true);
      expect(resultado.indicadores.ON_TIME).toBe(1);
      expect(resultado.indicadores.DUPLICATE_EVENT).toBe(0);
      expect(resultado.totalRegistrosFuturos).toBe(2);
    });
  });

  describe("Integridade dos registros", () => {
    it("reprova evento terminal duplicado", () => {
      const [evento, alerta] = criarRegistros();

      const resultado = analisar([
        evento,
        { ...evento },
        alerta,
      ]);

      expect(resultado.aprovado).toBe(false);
      expect(resultado.indicadores.DUPLICATE_EVENT).toBe(1);

      expect(
        possuiProblema(
          resultado,
          "DUPLICATE_EVENT",
          "INTEGRITY",
        ),
      ).toBe(true);

      expect(
        possuiProblema(
          resultado,
          "DUPLICATE_EVENT",
          "OPERATIONAL",
        ),
      ).toBe(true);
    });

    it("reprova alerta duplicado", () => {
      const [evento, alerta] = criarRegistros();

      const resultado = analisar([
        evento,
        alerta,
        { ...alerta },
      ]);

      expect(resultado.aprovado).toBe(false);

      expect(
        possuiProblema(
          resultado,
          "DUPLICATE_ALERT",
          "INTEGRITY",
        ),
      ).toBe(true);
    });

    it("reprova evento sem alerta", () => {
      const resultado = analisar([
        criarEvento(),
      ]);

      expect(resultado.aprovado).toBe(false);

      expect(
        possuiProblema(
          resultado,
          "MISSING_ALERT",
          "INTEGRITY",
        ),
      ).toBe(true);
    });

    it("reprova alerta órfão", () => {
      const resultado = analisar([
        criarAlertaReconciliacao(criarEvento()),
      ]);

      expect(resultado.aprovado).toBe(false);

      expect(
        possuiProblema(
          resultado,
          "ORPHAN_ALERT",
          "INTEGRITY",
        ),
      ).toBe(true);
    });

    it("reprova alerta incompatível com o evento", () => {
      const [evento, alerta] = criarRegistros();

      const resultado = analisar([
        evento,
        {
          ...alerta,
          severity: "ERROR",
        },
      ]);

      expect(resultado.aprovado).toBe(false);

      expect(
        possuiProblema(
          resultado,
          "INCONSISTENT_ALERT",
          "INTEGRITY",
        ),
      ).toBe(true);
    });

    it("reprova evento com status incompatível", () => {
      const resultado = analisar(
        criarRegistros({
          status: "FAILED",
        }),
      );

      expect(resultado.aprovado).toBe(false);

      expect(
        possuiProblema(
          resultado,
          "INCONSISTENT_EVENT",
          "INTEGRITY",
        ),
      ).toBe(true);
    });

    it("reprova execução não prevista no manifesto", () => {
      const resultado = analisar([
        ...criarRegistros(),
        ...criarRegistros({
          executionId: EXECUTION_ID_INESPERADO,
        }),
      ]);

      expect(resultado.aprovado).toBe(false);

      expect(resultado.completude.totalInesperadas).toBe(1);

      expect(
        possuiProblema(
          resultado,
          "UNEXPECTED_EXECUTION",
          "COMPLETENESS",
        ),
      ).toBe(true);
    });

    it("aceita registros em ordem diferente", () => {
      const registros = criarRegistros().reverse();

      const resultado = analisar(registros);

      expect(resultado.aprovado).toBe(true);
      expect(resultado.indicadores.ON_TIME).toBe(1);
    });
  });

  describe("Validação de identificadores", () => {
    it.each([
      undefined,
      null,
      "",
      "identificador-invalido",
      123,
      true,
      `${EXECUTION_ID}\n`,
      "550e8400-e29b-11d4-a716-446655440010",
    ])(
      "reprova executionId inválido: %j",
      (executionId) => {
        const resultado = analisar(
          criarRegistros({ executionId }),
        );

        expect(resultado.aprovado).toBe(false);

        expect(
          possuiProblema(
            resultado,
            "INVALID_EXECUTION_ID",
            "OPERATIONAL",
          ),
        ).toBe(true);
      },
    );

    it("reprova registros legados sem identificador", () => {
      const evento = criarEvento();

      delete evento.executionId;

      const resultado = analisar([
        evento,
        criarAlertaReconciliacao(evento),
      ]);

      expect(resultado.aprovado).toBe(false);

      expect(resultado.integridade.registrosLegados).toBe(2);

      expect(
        possuiProblema(
          resultado,
          "INVALID_EXECUTION_ID",
          "OPERATIONAL",
        ),
      ).toBe(true);
    });

    it("correlaciona identificadores em maiúsculas", () => {
      const resultado = analisar(
        criarRegistros({
          executionId: EXECUTION_ID.toUpperCase(),
        }),
      );

      expect(resultado.aprovado).toBe(true);

      expect(resultado.resultados[0].executionId)
        .toBe(EXECUTION_ID);
    });

    it("normaliza identificadores do manifesto", () => {
      const resultado = analisar(
        criarRegistros(),
        REFERENCIA,
        criarManifesto({
          executionId: EXECUTION_ID.toUpperCase(),
        }),
      );

      expect(resultado.aprovado).toBe(true);

      expect(resultado.resultados[0].executionId)
        .toBe(EXECUTION_ID);
    });
  });

  describe("Consistência dos timestamps", () => {
    it.each([
      undefined,
      null,
      "",
      "timestamp-invalido",
      "2026-11-26T18:20:00Z",
      "2026-11-26T15:20:00.000-03:00",
      "2026-02-30T18:20:00.000Z",
      "2026-11-26T18:20:00.000Z\n",
      123,
    ])(
      "reprova timestamp terminal inválido: %j",
      (timestamp) => {
        const resultado = analisar(
          criarRegistros({ timestamp }),
        );

        expect(resultado.aprovado).toBe(false);

        expect(resultado.indicadores.INVALID_TIMESTAMP)
          .toBe(1);

        expect(
          possuiProblema(
            resultado,
            "INVALID_TIMESTAMP",
            "OPERATIONAL",
          ),
        ).toBe(true);

        expect(resultado.totalRegistrosObservados).toBe(2);
      },
    );

    it("reprova alerta com timestamp anterior ao evento", () => {
      const [evento, alerta] = criarRegistros();

      const resultado = analisar([
        evento,
        {
          ...alerta,
          timestamp: "2026-11-26T18:19:59.999Z",
        },
      ]);

      expect(resultado.aprovado).toBe(false);
      expect(resultado.temporal.consistente).toBe(false);

      expect(
        possuiProblema(
          resultado,
          "ALERT_BEFORE_EVENT",
          "TEMPORAL",
        ),
      ).toBe(true);
    });

    it("reprova alerta sem timestamp", () => {
      const [evento, alerta] = criarRegistros();

      delete alerta.timestamp;

      const resultado = analisar([
        evento,
        alerta,
      ]);

      expect(resultado.aprovado).toBe(false);

      expect(
        possuiProblema(
          resultado,
          "MISSING_TIMESTAMP",
          "TEMPORAL",
        ),
      ).toBe(true);
    });

    it("reprova alerta com timestamp inválido", () => {
      const [evento, alerta] = criarRegistros();

      const resultado = analisar([
        evento,
        {
          ...alerta,
          timestamp: "invalido",
        },
      ]);

      expect(resultado.aprovado).toBe(false);

      expect(
        possuiProblema(
          resultado,
          "INVALID_TIMESTAMP",
          "TEMPORAL",
        ),
      ).toBe(true);
    });
  });

  describe("Validação dos argumentos", () => {
    it.each([
      [null],
      [undefined],
      [{}],
      [[]],
      [{ schemaVersion: 2, expectedExecutions: [] }],
      [{ schemaVersion: 1 }],
    ])(
      "rejeita manifesto inválido: %j",
      (manifesto) => {
        expect(() =>
          analisarOperacaoReconciliacao(
            manifesto,
            [],
            { referencia: REFERENCIA },
          ),
        ).toThrow(TypeError);
      },
    );

    it.each([
      [null],
      [undefined],
      [{}],
      [""],
      [123],
      [true],
    ])(
      "rejeita registros que não sejam array: %j",
      (registros) => {
        expect(() =>
          analisarOperacaoReconciliacao(
            criarManifesto(),
            registros,
            { referencia: REFERENCIA },
          ),
        ).toThrow(TypeError);
      },
    );

    it.each([
      undefined,
      null,
      "",
      "invalida",
      "2026-11-26T18:45:00Z",
      "2026-11-26T15:45:00.000-03:00",
      "2026-02-30T18:45:00.000Z",
      `${REFERENCIA}\n`,
      123,
    ])(
      "rejeita referência inválida: %j",
      (referencia) => {
        expect(() =>
          analisarOperacaoReconciliacao(
            criarManifesto(),
            [],
            { referencia },
          ),
        ).toThrow(TypeError);
      },
    );

    it("rejeita manifesto sem scheduledAt", () => {
      const manifesto = criarManifesto();

      delete manifesto.expectedExecutions[0].scheduledAt;

      expect(() =>
        analisar([], REFERENCIA, manifesto),
      ).toThrow(TypeError);
    });

    it("rejeita manifesto com prazo anterior ao agendamento", () => {
      expect(() =>
        analisar(
          [],
          REFERENCIA,
          criarManifesto({
            expectedBy: "2026-11-26T17:00:00.000Z",
          }),
        ),
      ).toThrow(TypeError);
    });

    it("rejeita registros inválidos dentro do array", () => {
      const resultado = analisar([
        ...criarRegistros(),
        null,
        123,
        [],
      ]);

      expect(resultado.aprovado).toBe(false);

      expect(
        possuiProblema(
          resultado,
          "INVALID_RECORD",
          "INTEGRITY",
        ),
      ).toBe(true);
    });
  });

  describe("Relatório operacional consolidado", () => {
    it("aprova manifesto vazio sem registros", () => {
      const resultado = analisar(
        [],
        REFERENCIA,
        {
          schemaVersion: 1,
          expectedExecutions: [],
        },
      );

      expect(resultado.aprovado).toBe(true);
      expect(resultado.totalEsperadas).toBe(0);
      expect(resultado.totalProblemas).toBe(0);
      expect(resultado.resultados).toEqual([]);

      expect(
        Object.values(resultado.indicadores)
          .reduce((total, valor) => total + valor, 0),
      ).toBe(0);
    });

    it("mantém os totais de registros consistentes", () => {
      const resultado = analisar([
        ...criarRegistros(),
        ...criarRegistros({
          timestamp: "2026-11-26T19:00:00.000Z",
        }),
      ]);

      expect(resultado.totalRegistrosRecebidos).toBe(
        resultado.totalRegistrosObservados +
          resultado.totalRegistrosFuturos,
      );
    });

    it("mantém o total de problemas consistente", () => {
      const resultado = analisar([]);

      expect(resultado.totalProblemas)
        .toBe(resultado.problemas.length);

      expect(resultado.totalProblemas)
        .toBeGreaterThan(0);
    });

    it("não modifica manifesto nem registros recebidos", () => {
      const manifesto = criarManifesto();
      const registros = criarRegistros();

      const manifestoOriginal = structuredClone(manifesto);
      const registrosOriginais = structuredClone(registros);

      Object.freeze(manifesto.expectedExecutions[0]);
      Object.freeze(manifesto.expectedExecutions);
      Object.freeze(manifesto);

      registros.forEach(Object.freeze);
      Object.freeze(registros);

      const resultado = analisar(
        registros,
        REFERENCIA,
        manifesto,
      );

      expect(resultado.aprovado).toBe(true);

      expect(manifesto).toEqual(manifestoOriginal);
      expect(registros).toEqual(registrosOriginais);
    });

    it("produz resultados determinísticos", () => {
      const manifesto = criarManifesto();
      const registros = criarRegistros();

      const primeiro = analisar(
        registros,
        REFERENCIA,
        manifesto,
      );

      const segundo = analisar(
        registros,
        REFERENCIA,
        manifesto,
      );

      expect(primeiro).toEqual(segundo);
    });

    it("correlaciona as quatro execuções da fixture", () => {
      const manifesto = JSON.parse(
        readFileSync(
          new URL(
            "./fixtures/refund-reconciliation.scheduled-executions.json",
            import.meta.url,
          ),
          "utf8",
        ),
      );

      const registros = [
        ...criarRegistros({
          executionId:
            manifesto.expectedExecutions[0].executionId,
          timestamp: "2026-11-26T18:20:00.000Z",
        }),

        ...criarRegistros({
          executionId:
            manifesto.expectedExecutions[1].executionId,
          timestamp: "2026-11-26T19:45:00.000Z",
        }),
      ];

      const resultado = analisar(
        registros,
        "2026-11-26T20:45:00.000Z",
        manifesto,
      );

      expect(resultado.aprovado).toBe(false);
      expect(resultado.totalEsperadas).toBe(4);

      expect(resultado.indicadores).toEqual({
        SCHEDULED: 1,
        PENDING: 0,
        ON_TIME: 1,
        LATE: 1,
        OVERDUE: 1,
        BEFORE_SCHEDULE: 0,
        INVALID_TIMESTAMP: 0,
        DUPLICATE_EVENT: 0,
      });

      expect(
        resultado.resultados.map(
          ({ status }) => status,
        ),
      ).toEqual([
        "ON_TIME",
        "LATE",
        "OVERDUE",
        "SCHEDULED",
      ]);

      expect(
        resultado.resultados.map(
          ({ atrasoMs }) => atrasoMs,
        ),
      ).toEqual([
        0,
        900000,
        900000,
        null,
      ]);

      expect(resultado.integridade.integro).toBe(true);
      expect(resultado.temporal.consistente).toBe(true);
      expect(resultado.completude.totalEncontradas).toBe(2);
      expect(resultado.completude.totalAusentes).toBe(2);

      expect(
        resultado.problemas.filter(
          (problema) =>
            problema.tipo === "MISSING_EXECUTION" &&
            problema.origem === "COMPLETENESS",
        ),
      ).toHaveLength(1);

      expect(
        Object.values(resultado.indicadores)
          .reduce((total, valor) => total + valor, 0),
      ).toBe(resultado.totalEsperadas);
    });
  });
});
