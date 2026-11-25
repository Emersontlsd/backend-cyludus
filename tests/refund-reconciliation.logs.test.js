import { describe, expect, it } from "vitest";

import {
  extrairRegistrosReconciliacao,
  analisarLogsReconciliacao,
  analisarArquivoLogsReconciliacao,
  analisarLogsComManifestoReconciliacao,
  analisarLogsComValidacaoTemporalReconciliacao,
  analisarLogsComPrazosReconciliacao,
} from "../src/modules/monitoring/refund-reconciliation.logs.js";

import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ID = "550e8400-e29b-41d4-a716-446655440000";

const evento = {
  executionId: ID,
  event: "REFUND_RECONCILIATION_COMPLETED",
  status: "SUCCESS",
  exitCode: 0,
};

const alerta = {
  source: "refund-reconciliation",
  executionId: ID,
  event: "REFUND_RECONCILIATION_COMPLETED",
  severity: "INFO",
  requiresAttention: false,
};

function gerarConteudo(...linhas) {
  return linhas
    .map((linha) => (typeof linha === "string" ? linha : JSON.stringify(linha)))
    .join("\n");
}

describe("Leitura operacional dos logs de reconciliação", () => {
  it("extrai evento e alerta JSON", () => {
    const resultado = extrairRegistrosReconciliacao(
      gerarConteudo(evento, alerta),
    );

    expect(resultado.registros).toHaveLength(2);
    expect(resultado.linhasInvalidas).toBe(0);
  });

  it("ignora mensagens comuns do executor", () => {
    const resultado = extrairRegistrosReconciliacao(
      gerarConteudo("Iniciando reconciliação de reembolsos...", evento, alerta),
    );

    expect(resultado.registros).toHaveLength(2);
    expect(resultado.linhasInvalidas).toBe(0);
    expect(resultado.linhasIgnoradas).toBe(1);
  });

  it("ignora JSON não relacionado", () => {
    const resultado = extrairRegistrosReconciliacao(
      gerarConteudo({ event: "OUTRO_EVENTO" }, evento, alerta),
    );

    expect(resultado.registros).toHaveLength(2);
    expect(resultado.linhasIgnoradas).toBe(1);
  });

  it("contabiliza JSON inválido", () => {
    const resultado = extrairRegistrosReconciliacao(
      gerarConteudo("{json inválido", evento),
    );

    expect(resultado.linhasInvalidas).toBe(1);
    expect(resultado.registros).toHaveLength(1);
  });

  it("ignora linhas vazias", () => {
    const resultado = extrairRegistrosReconciliacao(
      "\n\n" + gerarConteudo(evento, alerta) + "\n",
    );

    expect(resultado.registros).toHaveLength(2);
    expect(resultado.linhasInvalidas).toBe(0);
  });

  it("analisa logs íntegros", () => {
    const resultado = analisarLogsReconciliacao(gerarConteudo(evento, alerta));

    expect(resultado.integro).toBe(true);
    expect(resultado.totalEventos).toBe(1);
    expect(resultado.totalAlertas).toBe(1);
  });

  it("detecta evento sem alerta", () => {
    const resultado = analisarLogsReconciliacao(gerarConteudo(evento));

    expect(resultado.integro).toBe(false);
    expect(
      resultado.problemas.some((problema) => problema.tipo === "MISSING_ALERT"),
    ).toBe(true);
  });

  it("detecta alerta órfão", () => {
    const resultado = analisarLogsReconciliacao(gerarConteudo(alerta));

    expect(
      resultado.problemas.some((problema) => problema.tipo === "ORPHAN_ALERT"),
    ).toBe(true);
  });

  it("detecta evento duplicado", () => {
    const resultado = analisarLogsReconciliacao(
      gerarConteudo(evento, evento, alerta),
    );

    expect(
      resultado.problemas.some(
        (problema) => problema.tipo === "DUPLICATE_EVENT",
      ),
    ).toBe(true);
  });

  it("aceita registros antigos sem executionId", () => {
    const { executionId: idEvento, ...eventoLegado } = evento;
    const { executionId: idAlerta, ...alertaLegado } = alerta;

    const resultado = analisarLogsReconciliacao(
      gerarConteudo(eventoLegado, alertaLegado),
    );

    expect(resultado.integro).toBe(true);
    expect(resultado.registrosLegados).toBe(2);
  });

  it("rejeita conteúdo que não seja string", () => {
    expect(() => extrairRegistrosReconciliacao(null)).toThrow(TypeError);
  });

  it("rejeita caminho vazio", async () => {
    await expect(analisarArquivoLogsReconciliacao("")).rejects.toThrow(
      TypeError,
    );
  });

  it("lê um arquivo real sem modificar seu conteúdo", async () => {
    const diretorio = await mkdtemp(join(tmpdir(), "cyludus-logs-"));

    const caminho = join(diretorio, "reconciliacao.jsonl");
    const conteudo = gerarConteudo(evento, alerta);

    try {
      await writeFile(caminho, conteudo, "utf8");

      const resultado = await analisarArquivoLogsReconciliacao(caminho);

      expect(resultado.integro).toBe(true);
      expect(resultado.totalRegistros).toBe(2);
    } finally {
      await rm(diretorio, {
        recursive: true,
        force: true,
      });
    }
  });

  describe("Integração entre integridade e completude", () => {
    const manifesto = {
      schemaVersion: 1,
      expectedExecutions: [
        {
          executionId: ID,
          expectedEvent: "REFUND_RECONCILIATION_COMPLETED",
        },
      ],
    };

    it("aprova logs íntegros e completos", () => {
      const resultado = analisarLogsComManifestoReconciliacao(
        gerarConteudo(evento, alerta),
        manifesto,
      );

      expect(resultado.aprovado).toBe(true);
      expect(resultado.integridade.integro).toBe(true);
      expect(resultado.completude.completo).toBe(true);
      expect(resultado.completude.totalEncontradas).toBe(1);
    });

    it("reprova quando falta uma execução esperada", () => {
      const resultado = analisarLogsComManifestoReconciliacao("", manifesto);

      expect(resultado.aprovado).toBe(false);
      expect(resultado.completude.totalAusentes).toBe(1);
      expect(resultado.completude.problemas).toContainEqual({
        tipo: "MISSING_EXECUTION",
        executionId: ID,
      });
    });

    it("reprova quando falta o alerta", () => {
      const resultado = analisarLogsComManifestoReconciliacao(
        gerarConteudo(evento),
        manifesto,
      );

      expect(resultado.aprovado).toBe(false);
      expect(resultado.integridade.integro).toBe(false);
      expect(resultado.completude.completo).toBe(true);
    });

    it("reprova quando existe JSON inválido", () => {
      const resultado = analisarLogsComManifestoReconciliacao(
        gerarConteudo(evento, alerta, "{json inválido"),
        manifesto,
      );

      expect(resultado.aprovado).toBe(false);
      expect(resultado.integridade.integro).toBe(true);
      expect(resultado.completude.completo).toBe(true);
      expect(resultado.linhasInvalidas).toBe(1);
    });

    it("rejeita manifesto inválido", () => {
      expect(() =>
        analisarLogsComManifestoReconciliacao(
          gerarConteudo(evento, alerta),
          {},
        ),
      ).toThrow(TypeError);
    });
  });

  const INICIO_TEMPORAL = "2026-11-20T10:00:00.000Z";
  const FIM_TEMPORAL = "2026-11-20T12:00:00.000Z";

  const JANELA_TEMPORAL = {
    inicio: INICIO_TEMPORAL,
    fim: FIM_TEMPORAL,
  };

  it("aprova logs com integridade e consistência temporal", () => {
    const timestamp = "2026-11-20T11:00:00.000Z";

    const resultado = analisarLogsComValidacaoTemporalReconciliacao(
      gerarConteudo({ ...evento, timestamp }, { ...alerta, timestamp }),
      JANELA_TEMPORAL,
    );

    expect(resultado.aprovado).toBe(true);
    expect(resultado.integridade.integro).toBe(true);
    expect(resultado.temporal.consistente).toBe(true);
    expect(resultado.completude).toBeNull();
  });

  it("reprova logs com timestamp fora da janela", () => {
    const timestamp = "2026-11-20T13:00:00.000Z";

    const resultado = analisarLogsComValidacaoTemporalReconciliacao(
      gerarConteudo({ ...evento, timestamp }, { ...alerta, timestamp }),
      JANELA_TEMPORAL,
    );

    expect(resultado.aprovado).toBe(false);
    expect(resultado.integridade.integro).toBe(true);

    expect(resultado.temporal.problemas).toContainEqual(
      expect.objectContaining({ tipo: "AFTER_WINDOW" }),
    );
  });

  it("reprova logs sem timestamp na validação temporal", () => {
    const resultado = analisarLogsComValidacaoTemporalReconciliacao(
      gerarConteudo(evento, alerta),
      JANELA_TEMPORAL,
    );

    expect(resultado.aprovado).toBe(false);
    expect(resultado.integridade.integro).toBe(true);

    expect(resultado.temporal.problemas).toContainEqual(
      expect.objectContaining({ tipo: "MISSING_TIMESTAMP" }),
    );
  });

  it("reprova JSONL inválido mesmo com timestamps válidos", () => {
    const timestamp = "2026-11-20T11:00:00.000Z";

    const resultado = analisarLogsComValidacaoTemporalReconciliacao(
      gerarConteudo(
        "{json inválido",
        { ...evento, timestamp },
        { ...alerta, timestamp },
      ),
      JANELA_TEMPORAL,
    );

    expect(resultado.aprovado).toBe(false);
    expect(resultado.linhasInvalidas).toBe(1);
    expect(resultado.temporal.consistente).toBe(true);
  });

  it("combina integridade, completude e análise temporal", () => {
    const timestamp = "2026-11-20T11:00:00.000Z";

    const manifesto = {
      schemaVersion: 1,
      expectedExecutions: [
        {
          executionId: ID,
          expectedEvent: "REFUND_RECONCILIATION_COMPLETED",
        },
      ],
    };

    const resultado = analisarLogsComValidacaoTemporalReconciliacao(
      gerarConteudo({ ...evento, timestamp }, { ...alerta, timestamp }),
      JANELA_TEMPORAL,
      manifesto,
    );

    expect(resultado.aprovado).toBe(true);
    expect(resultado.integridade.integro).toBe(true);
    expect(resultado.temporal.consistente).toBe(true);
    expect(resultado.completude.completo).toBe(true);
  });

  it("preserva os resultados das análises anteriores", () => {
    const resultado = analisarLogsReconciliacao(gerarConteudo(evento, alerta));

    expect(resultado.integro).toBe(true);
    expect(resultado.totalEventos).toBe(1);
    expect(resultado.totalAlertas).toBe(1);
  });

  describe("Integração entre logs e monitoramento de prazos", () => {
    const PRAZO = "2026-11-24T18:00:00.000Z";
    const REFERENCIA = "2026-11-24T21:00:00.000Z";
    const TIMESTAMP = "2026-11-24T17:45:00.000Z";

    const manifesto = {
      schemaVersion: 1,
      expectedExecutions: [
        {
          executionId: ID,
          expectedEvent: "REFUND_RECONCILIATION_COMPLETED",
          expectedBy: PRAZO,
        },
      ],
    };

    const eventoComTimestamp = {
      ...evento,
      timestamp: TIMESTAMP,
    };

    const alertaComTimestamp = {
      ...alerta,
      timestamp: TIMESTAMP,
    };

    const opcoes = {
      referencia: REFERENCIA,
    };

    it("aprova logs íntegros com execução dentro do prazo", () => {
      const resultado = analisarLogsComPrazosReconciliacao(
        gerarConteudo(eventoComTimestamp, alertaComTimestamp),
        manifesto,
        opcoes,
      );

      expect(resultado.aprovado).toBe(true);
      expect(resultado.integridade.integro).toBe(true);
      expect(resultado.prazos.aprovado).toBe(true);
      expect(resultado.prazos.indicadores.ON_TIME).toBe(1);
      expect(resultado.prazos.totalProblemas).toBe(0);
      expect(resultado.linhasInvalidas).toBe(0);
      expect(resultado.linhasIgnoradas).toBe(0);
    });

    it("reprova execução concluída com atraso", () => {
      const timestamp = "2026-11-24T18:30:00.000Z";

      const resultado = analisarLogsComPrazosReconciliacao(
        gerarConteudo({ ...evento, timestamp }, { ...alerta, timestamp }),
        manifesto,
        opcoes,
      );

      expect(resultado.aprovado).toBe(false);
      expect(resultado.integridade.integro).toBe(true);
      expect(resultado.prazos.aprovado).toBe(false);
      expect(resultado.prazos.indicadores.LATE).toBe(1);
      expect(resultado.prazos.resultados[0].atrasoMs).toBe(1800000);
    });

    it("reprova execução ausente com prazo vencido", () => {
      const resultado = analisarLogsComPrazosReconciliacao(
        "",
        manifesto,
        opcoes,
      );

      expect(resultado.aprovado).toBe(false);
      expect(resultado.integridade.integro).toBe(true);
      expect(resultado.prazos.indicadores.OVERDUE).toBe(1);
      expect(resultado.prazos.resultados[0].atrasoMs).toBe(10800000);
    });

    it("aprova execução pendente antes do vencimento", () => {
      const resultado = analisarLogsComPrazosReconciliacao("", manifesto, {
        referencia: "2026-11-24T17:00:00.000Z",
      });

      expect(resultado.aprovado).toBe(true);
      expect(resultado.prazos.indicadores.PENDING).toBe(1);
      expect(resultado.prazos.totalProblemas).toBe(0);
    });

    it("reprova evento pontual sem alerta correspondente", () => {
      const resultado = analisarLogsComPrazosReconciliacao(
        gerarConteudo(eventoComTimestamp),
        manifesto,
        opcoes,
      );

      expect(resultado.aprovado).toBe(false);
      expect(resultado.integridade.integro).toBe(false);
      expect(resultado.prazos.aprovado).toBe(true);
      expect(resultado.prazos.indicadores.ON_TIME).toBe(1);
    });

    it("reprova logs com JSON inválido", () => {
      const resultado = analisarLogsComPrazosReconciliacao(
        gerarConteudo(eventoComTimestamp, alertaComTimestamp, "{json inválido"),
        manifesto,
        opcoes,
      );

      expect(resultado.aprovado).toBe(false);
      expect(resultado.integridade.integro).toBe(true);
      expect(resultado.prazos.aprovado).toBe(true);
      expect(resultado.linhasInvalidas).toBe(1);
    });

    it("preserva a contabilização de linhas ignoradas", () => {
      const resultado = analisarLogsComPrazosReconciliacao(
        gerarConteudo(
          "Iniciando reconciliação...",
          { event: "OUTRO_EVENTO" },
          eventoComTimestamp,
          alertaComTimestamp,
        ),
        manifesto,
        opcoes,
      );

      expect(resultado.aprovado).toBe(true);
      expect(resultado.linhasIgnoradas).toBe(2);
      expect(resultado.linhasInvalidas).toBe(0);
    });

    it("reprova evento com timestamp ausente", () => {
      const resultado = analisarLogsComPrazosReconciliacao(
        gerarConteudo(evento, alerta),
        manifesto,
        opcoes,
      );

      expect(resultado.aprovado).toBe(false);
      expect(resultado.prazos.indicadores.INVALID_TIMESTAMP).toBe(1);
    });

    it("reprova eventos finais duplicados", () => {
      const resultado = analisarLogsComPrazosReconciliacao(
        gerarConteudo(
          eventoComTimestamp,
          eventoComTimestamp,
          alertaComTimestamp,
        ),
        manifesto,
        opcoes,
      );

      expect(resultado.aprovado).toBe(false);
      expect(resultado.integridade.integro).toBe(false);
      expect(resultado.prazos.indicadores.DUPLICATE_EVENT).toBe(1);
    });

    it("ignora eventos futuros na análise de prazos", () => {
      const timestamp = "2026-11-24T22:00:00.000Z";

      const resultado = analisarLogsComPrazosReconciliacao(
        gerarConteudo({ ...evento, timestamp }, { ...alerta, timestamp }),
        manifesto,
        opcoes,
      );

      expect(resultado.aprovado).toBe(false);
      expect(resultado.integridade.integro).toBe(true);
      expect(resultado.prazos.indicadores.OVERDUE).toBe(1);
      expect(resultado.prazos.indicadores.LATE).toBe(0);
    });

    it("aceita manifesto com execução sem prazo definido", () => {
      const resultado = analisarLogsComPrazosReconciliacao(
        "",
        {
          schemaVersion: 1,
          expectedExecutions: [
            {
              executionId: ID,
            },
          ],
        },
        opcoes,
      );

      expect(resultado.aprovado).toBe(true);
      expect(resultado.prazos.indicadores.NO_DEADLINE).toBe(1);
      expect(resultado.prazos.totalProblemas).toBe(0);
    });

    it("rejeita manifesto inválido", () => {
      expect(() => analisarLogsComPrazosReconciliacao("", {}, opcoes)).toThrow(
        TypeError,
      );
    });

    it("rejeita referência inválida", () => {
      expect(() =>
        analisarLogsComPrazosReconciliacao("", manifesto, {
          referencia: "invalida",
        }),
      ).toThrow(TypeError);
    });

    it("rejeita referência ausente", () => {
      expect(() => analisarLogsComPrazosReconciliacao("", manifesto)).toThrow(
        TypeError,
      );
    });

    it("rejeita conteúdo que não seja string", () => {
      expect(() =>
        analisarLogsComPrazosReconciliacao(null, manifesto, opcoes),
      ).toThrow(TypeError);
    });

    it("preserva o comportamento da análise de completude", () => {
      const resultadoPrazos = analisarLogsComPrazosReconciliacao(
        "",
        manifesto,
        {
          referencia: "2026-11-24T17:00:00.000Z",
        },
      );

      const resultadoCompletude = analisarLogsComManifestoReconciliacao(
        "",
        manifesto,
      );

      expect(resultadoPrazos.aprovado).toBe(true);
      expect(resultadoPrazos.prazos.indicadores.PENDING).toBe(1);

      expect(resultadoCompletude.aprovado).toBe(false);
      expect(resultadoCompletude.completude.totalAusentes).toBe(1);
    });
  });
});
