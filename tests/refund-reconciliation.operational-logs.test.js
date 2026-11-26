
import { describe, it, expect } from "vitest";

import {
  analisarLogsComAgendamentoReconciliacao,
} from "../src/modules/monitoring/refund-reconciliation.logs.js";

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

function criarRegistros(alteracoes = {}) {
  const evento = {
    executionId: EXECUTION_ID,
    event: COMPLETED,
    status: "SUCCESS",
    exitCode: 0,
    timestamp: "2026-11-26T18:20:00.000Z",
    ...alteracoes,
  };

  return [
    evento,
    criarAlertaReconciliacao(evento),
  ];
}

function serializar(registros, separador = "\n") {
  return registros
    .map((registro) => JSON.stringify(registro))
    .join(separador);
}

function analisar(
  conteudo = "",
  referencia = REFERENCIA,
  manifesto = criarManifesto(),
) {
  return analisarLogsComAgendamentoReconciliacao(
    conteudo,
    manifesto,
    { referencia },
  );
}

describe("Integração JSONL do analisador operacional", () => {
  describe("Processamento de logs válidos", () => {
    it("aprova evento e alerta dentro do prazo", () => {
      const resultado = analisar(
        serializar(criarRegistros()),
      );

      expect(resultado.aprovado).toBe(true);
      expect(resultado.operacional.aprovado).toBe(true);
      expect(resultado.operacional.indicadores.ON_TIME)
        .toBe(1);

      expect(resultado.linhasIgnoradas).toBe(0);
      expect(resultado.linhasInvalidas).toBe(0);
    });

    it("preserva o resultado do analisador direto", () => {
      const registros = criarRegistros();
      const manifesto = criarManifesto();

      const direto = analisarOperacaoReconciliacao(
        manifesto,
        registros,
        { referencia: REFERENCIA },
      );

      const integrado = analisar(
        serializar(registros),
        REFERENCIA,
        manifesto,
      );

      expect(integrado.operacional).toEqual(direto);
    });

    it.each([
      ["LF", "\n"],
      ["CRLF", "\r\n"],
    ])(
      "aceita separador de linhas %s",
      (_, separador) => {
        const resultado = analisar(
          serializar(criarRegistros(), separador),
        );

        expect(resultado.aprovado).toBe(true);
        expect(resultado.linhasInvalidas).toBe(0);
      },
    );

    it("ignora linhas vazias", () => {
      const conteudo =
        "\n\n" +
        serializar(criarRegistros()) +
        "\n   \n\n";

      const resultado = analisar(conteudo);

      expect(resultado.aprovado).toBe(true);
      expect(resultado.linhasIgnoradas).toBe(0);
      expect(resultado.linhasInvalidas).toBe(0);
    });

    it("aceita espaços ao redor dos registros", () => {
      const conteudo = criarRegistros()
        .map((registro) =>
          `  ${JSON.stringify(registro)}  `,
        )
        .join("\n");

      expect(analisar(conteudo).aprovado).toBe(true);
    });

    it("aceita alerta antes do evento na ordem do arquivo", () => {
      const registros = criarRegistros().reverse();

      const resultado = analisar(
        serializar(registros),
      );

      expect(resultado.aprovado).toBe(true);
      expect(resultado.operacional.indicadores.ON_TIME)
        .toBe(1);
    });
  });

  describe("Filtragem de conteúdo", () => {
    it("ignora mensagens informativas comuns", () => {
      const conteudo = [
        "Iniciando processamento.",
        serializar(criarRegistros()),
        "Processamento finalizado.",
      ].join("\n");

      const resultado = analisar(conteudo);

      expect(resultado.aprovado).toBe(true);
      expect(resultado.linhasIgnoradas).toBe(2);
      expect(resultado.linhasInvalidas).toBe(0);
    });

    it("ignora registros JSON de outros módulos", () => {
      const conteudo = [
        JSON.stringify({
          source: "users",
          event: "USER_CREATED",
        }),
        serializar(criarRegistros()),
      ].join("\n");

      const resultado = analisar(conteudo);

      expect(resultado.aprovado).toBe(true);
      expect(resultado.linhasIgnoradas).toBe(1);

      expect(
        resultado.operacional.totalRegistrosRecebidos,
      ).toBe(2);
    });

    it.each([
      ["null", null],
      ["array", []],
      ["número", 123],
      ["booleano", true],
      ["string", "mensagem"],
    ])(
      "ignora valor JSON do tipo %s",
      (_, valor) => {
        const conteudo = [
          JSON.stringify(valor),
          serializar(criarRegistros()),
        ].join("\n");

        const resultado = analisar(conteudo);

        expect(resultado.aprovado).toBe(true);
        expect(resultado.linhasIgnoradas).toBe(1);
        expect(resultado.linhasInvalidas).toBe(0);
      },
    );

    it("contabiliza conteúdo misto corretamente", () => {
      const conteudo = [
        "",
        "Mensagem informativa",
        JSON.stringify({ source: "outro-modulo" }),
        serializar(criarRegistros()),
        "null",
        "",
      ].join("\n");

      const resultado = analisar(conteudo);

      expect(resultado.aprovado).toBe(true);
      expect(resultado.linhasIgnoradas).toBe(3);
      expect(resultado.linhasInvalidas).toBe(0);
    });
  });

  describe("JSON malformado", () => {
    it.each([
      "{",
      '{"event":',
      "[",
      "[1,",
      '{"source":"refund-reconciliation",}',
    ])(
      "reprova linha JSON inválida: %s",
      (linha) => {
        const conteudo = [
          serializar(criarRegistros()),
          linha,
        ].join("\n");

        const resultado = analisar(conteudo);

        expect(resultado.aprovado).toBe(false);
        expect(resultado.operacional.aprovado).toBe(true);
        expect(resultado.linhasInvalidas).toBe(1);
      },
    );

    it("contabiliza múltiplas linhas inválidas", () => {
      const conteudo = [
        "{",
        serializar(criarRegistros()),
        "[1,",
        "Mensagem informativa",
      ].join("\n");

      const resultado = analisar(conteudo);

      expect(resultado.aprovado).toBe(false);
      expect(resultado.operacional.aprovado).toBe(true);
      expect(resultado.linhasInvalidas).toBe(2);
      expect(resultado.linhasIgnoradas).toBe(1);
    });

    it("reprova JSON inválido mesmo antes do agendamento", () => {
      const resultado = analisar(
        "{",
        "2026-11-26T17:00:00.000Z",
      );

      expect(resultado.aprovado).toBe(false);
      expect(resultado.operacional.aprovado).toBe(true);
      expect(resultado.operacional.indicadores.SCHEDULED)
        .toBe(1);
      expect(resultado.linhasInvalidas).toBe(1);
    });
  });

  describe("Correlação com o planejamento", () => {
    it.each([
      [
        "2026-11-26T17:00:00.000Z",
        "SCHEDULED",
        true,
      ],
      [
        AGENDAMENTO,
        "PENDING",
        true,
      ],
      [
        PRAZO,
        "PENDING",
        true,
      ],
      [
        REFERENCIA,
        "OVERDUE",
        false,
      ],
    ])(
      "classifica logs vazios em %s como %s",
      (referencia, status, aprovado) => {
        const resultado = analisar("", referencia);

        expect(resultado.aprovado).toBe(aprovado);

        expect(
          resultado.operacional.indicadores[status],
        ).toBe(1);
      },
    );

    it.each([
      [
        "2026-11-26T17:59:59.999Z",
        "BEFORE_SCHEDULE",
      ],
      [
        "2026-11-26T18:30:00.001Z",
        "LATE",
      ],
    ])(
      "reprova evento em %s como %s",
      (timestamp, status) => {
        const resultado = analisar(
          serializar(criarRegistros({ timestamp })),
        );

        expect(resultado.aprovado).toBe(false);

        expect(
          resultado.operacional.indicadores[status],
        ).toBe(1);
      },
    );

    it("exclui registros posteriores à referência", () => {
      const resultado = analisar(
        serializar(criarRegistros()),
        "2026-11-26T18:10:00.000Z",
      );

      expect(resultado.aprovado).toBe(true);
      expect(resultado.operacional.indicadores.PENDING)
        .toBe(1);

      expect(
        resultado.operacional.totalRegistrosFuturos,
      ).toBe(2);

      expect(
        resultado.operacional.totalRegistrosObservados,
      ).toBe(0);
    });

    it("reprova execução não prevista", () => {
      const resultado = analisar(
        serializar([
          ...criarRegistros(),
          ...criarRegistros({
            executionId: EXECUTION_ID_INESPERADO,
          }),
        ]),
      );

      expect(resultado.aprovado).toBe(false);

      expect(resultado.operacional.problemas)
        .toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              origem: "COMPLETENESS",
              tipo: "UNEXPECTED_EXECUTION",
              executionId: EXECUTION_ID_INESPERADO,
            }),
          ]),
        );
    });

    it("reprova evento diferente do esperado", () => {
      const resultado = analisar(
        serializar(criarRegistros()),
        REFERENCIA,
        criarManifesto({
          expectedEvent: FAILED,
        }),
      );

      expect(resultado.aprovado).toBe(false);
      expect(resultado.operacional.indicadores.ON_TIME)
        .toBe(1);

      expect(resultado.operacional.problemas)
        .toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              tipo: "UNEXPECTED_EVENT",
              origem: "COMPLETENESS",
            }),
          ]),
        );
    });

    it("correlaciona identificadores em maiúsculas", () => {
      const resultado = analisar(
        serializar(
          criarRegistros({
            executionId: EXECUTION_ID.toUpperCase(),
          }),
        ),
      );

      expect(resultado.aprovado).toBe(true);

      expect(
        resultado.operacional.resultados[0].executionId,
      ).toBe(EXECUTION_ID);
    });
  });

  describe("Integridade operacional dos logs", () => {
    it("reprova evento sem alerta", () => {
      const [evento] = criarRegistros();

      const resultado = analisar(
        serializar([evento]),
      );

      expect(resultado.aprovado).toBe(false);

      expect(resultado.operacional.problemas)
        .toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              tipo: "MISSING_ALERT",
              origem: "INTEGRITY",
            }),
          ]),
        );
    });

    it("reprova alerta órfão", () => {
      const [, alerta] = criarRegistros();

      const resultado = analisar(
        serializar([alerta]),
      );

      expect(resultado.aprovado).toBe(false);

      expect(resultado.operacional.problemas)
        .toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              tipo: "ORPHAN_ALERT",
            }),
          ]),
        );
    });

    it("reprova eventos duplicados", () => {
      const [evento, alerta] = criarRegistros();

      const resultado = analisar(
        serializar([evento, evento, alerta]),
      );

      expect(resultado.aprovado).toBe(false);

      expect(
        resultado.operacional.indicadores.DUPLICATE_EVENT,
      ).toBe(1);
    });

    it("reprova alertas duplicados", () => {
      const [evento, alerta] = criarRegistros();

      const resultado = analisar(
        serializar([evento, alerta, alerta]),
      );

      expect(resultado.aprovado).toBe(false);

      expect(resultado.operacional.problemas)
        .toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              tipo: "DUPLICATE_ALERT",
            }),
          ]),
        );
    });

    it("reprova registro terminal sem identificador", () => {
      const registros = criarRegistros();

      registros.forEach((registro) => {
        delete registro.executionId;
      });

      const resultado = analisar(
        serializar(registros),
      );

      expect(resultado.aprovado).toBe(false);

      expect(resultado.operacional.problemas)
        .toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              tipo: "INVALID_EXECUTION_ID",
              origem: "OPERATIONAL",
            }),
          ]),
        );
    });

    it("reprova evento terminal sem timestamp", () => {
      const registros = criarRegistros();

      registros.forEach((registro) => {
        delete registro.timestamp;
      });

      const resultado = analisar(
        serializar(registros),
      );

      expect(resultado.aprovado).toBe(false);

      expect(
        resultado.operacional.indicadores.INVALID_TIMESTAMP,
      ).toBe(1);
    });
  });

  describe("Validação dos argumentos", () => {
    it.each([
      [undefined],
      [null],
      [123],
      [true],
      [{}],
      [[]],
    ])(
      "rejeita conteúdo que não seja string: %j",
      (conteudo) => {
        expect(() =>
          analisarLogsComAgendamentoReconciliacao(
            conteudo,
            criarManifesto(),
            { referencia: REFERENCIA },
          ),
        ).toThrow(TypeError);
      },
    );

    it("propaga erro de manifesto inválido", () => {
      expect(() =>
        analisar("", REFERENCIA, {}),
      ).toThrow(TypeError);
    });

    it("propaga erro de referência inválida", () => {
      expect(() =>
        analisar("", "referencia-invalida"),
      ).toThrow(TypeError);
    });

    it("rejeita ausência de referência", () => {
      expect(() =>
        analisarLogsComAgendamentoReconciliacao(
          "",
          criarManifesto(),
        ),
      ).toThrow(TypeError);
    });
  });
});
