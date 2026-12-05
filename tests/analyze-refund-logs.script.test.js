import { describe, expect, it, vi } from "vitest";

import {
  executarAnaliseLogs,
  interpretarArgumentosAnaliseLogs,
} from "../scripts/analyze-refund-logs.js";

import { gerarRelatorioLogsReconciliacao } from "../src/modules/monitoring/refund-reconciliation.report.js";

function criarDependencias(resultado) {
  return {
    caminho: "logs/reconciliacao.jsonl",
    analisar: vi.fn().mockResolvedValue(resultado),
    registrarInfo: vi.fn(),
    registrarErro: vi.fn(),
  };
}

function resultadoIntegro() {
  return {
    integro: true,
    totalRegistros: 2,
    totalEventos: 1,
    totalAlertas: 1,
    registrosLegados: 0,
    problemas: [],
    linhasIgnoradas: 0,
    linhasInvalidas: 0,
  };
}

describe("Comando de análise de logs da reconciliação", () => {
  it("retorna 0 para registros íntegros", async () => {
    const dependencias = criarDependencias(resultadoIntegro());

    const codigo = await executarAnaliseLogs(dependencias);

    expect(codigo).toBe(0);
    expect(dependencias.analisar).toHaveBeenCalledWith(
      "logs/reconciliacao.jsonl",
    );

    const relatorio = JSON.parse(dependencias.registrarInfo.mock.calls[0][0]);

    expect(relatorio.event).toBe("REFUND_RECONCILIATION_LOG_ANALYSIS");
    expect(relatorio.integro).toBe(true);
    expect(relatorio.timestamp).toBeDefined();
  });

  it("retorna 1 quando existem inconsistências", async () => {
    const dependencias = criarDependencias({
      ...resultadoIntegro(),
      integro: false,
      problemas: [
        {
          tipo: "MISSING_ALERT",
          executionId: "550e8400-e29b-41d4-a716-446655440000",
          detalhe: null,
        },
      ],
    });

    expect(await executarAnaliseLogs(dependencias)).toBe(1);
  });

  it("retorna 1 quando existem linhas inválidas", async () => {
    const dependencias = criarDependencias({
      ...resultadoIntegro(),
      linhasInvalidas: 2,
    });

    expect(await executarAnaliseLogs(dependencias)).toBe(1);
  });

  it("retorna 2 quando o caminho não é informado", async () => {
    const dependencias = criarDependencias(resultadoIntegro());
    dependencias.caminho = "";

    expect(await executarAnaliseLogs(dependencias)).toBe(2);
    expect(dependencias.analisar).not.toHaveBeenCalled();
    expect(dependencias.registrarErro).toHaveBeenCalledOnce();
  });

  it("retorna 2 quando ocorre erro de leitura", async () => {
    const dependencias = criarDependencias(resultadoIntegro());

    dependencias.analisar.mockRejectedValue(
      new Error("Arquivo não encontrado"),
    );

    expect(await executarAnaliseLogs(dependencias)).toBe(2);
    expect(dependencias.registrarErro).toHaveBeenCalledOnce();
  });

  it("não executa operações financeiras", async () => {
    const dependencias = criarDependencias(resultadoIntegro());

    await executarAnaliseLogs(dependencias);

    expect(dependencias.analisar).toHaveBeenCalledOnce();
    expect(dependencias.registrarErro).not.toHaveBeenCalled();
  });

  it("aprova análise com manifesto completo", async () => {
    const registrarInfo = vi.fn();
    const analisarComManifesto = vi.fn().mockResolvedValue({
      aprovado: true,
      integridade: { integro: true },
      completude: { completo: true },
      linhasIgnoradas: 0,
      linhasInvalidas: 0,
    });

    const codigo = await executarAnaliseLogs({
      caminho: "logs.jsonl",
      caminhoManifesto: "manifesto.json",
      analisarComManifesto,
      registrarInfo,
    });

    expect(codigo).toBe(0);
    expect(analisarComManifesto).toHaveBeenCalledWith(
      "logs.jsonl",
      "manifesto.json",
    );
    expect(registrarInfo).toHaveBeenCalledOnce();
  });

  it("reprova análise com manifesto incompleto", async () => {
    const analisarComManifesto = vi.fn().mockResolvedValue({
      aprovado: false,
      integridade: { integro: true },
      completude: {
        completo: false,
        totalAusentes: 1,
      },
      linhasIgnoradas: 0,
      linhasInvalidas: 0,
    });

    const codigo = await executarAnaliseLogs({
      caminho: "logs.jsonl",
      caminhoManifesto: "manifesto.json",
      analisarComManifesto,
      registrarInfo: vi.fn(),
    });

    expect(codigo).toBe(1);
  });

  it("rejeita caminho de manifesto vazio", async () => {
    const registrarErro = vi.fn();

    const codigo = await executarAnaliseLogs({
      caminho: "logs.jsonl",
      caminhoManifesto: "",
      registrarErro,
    });

    expect(codigo).toBe(2);
    expect(registrarErro).toHaveBeenCalled();
  });

  it("retorna erro quando não consegue ler o manifesto", async () => {
    const analisarComManifesto = vi.fn().mockRejectedValue(new Error("ENOENT"));

    const codigo = await executarAnaliseLogs({
      caminho: "logs.jsonl",
      caminhoManifesto: "inexistente.json",
      analisarComManifesto,
      registrarInfo: vi.fn(),
      registrarErro: vi.fn(),
    });

    expect(codigo).toBe(2);
  });

  it("preserva o tipo da inconsistência no JSON emitido", async () => {
    const registrarInfo = vi.fn();

    const analisarComManifesto = vi.fn().mockResolvedValue({
      aprovado: false,
      integridade: {
        integro: true,
        problemas: [],
      },
      completude: {
        completo: false,
        totalEsperadas: 2,
        totalEncontradas: 1,
        totalAusentes: 1,
        totalInesperadas: 0,
        problemas: [
          {
            tipo: "MISSING_EXECUTION",
            executionId: "550e8400-e29b-41d4-a716-446655440001",
          },
        ],
      },
      linhasIgnoradas: 0,
      linhasInvalidas: 0,
    });

    const codigo = await executarAnaliseLogs({
      caminho: "logs.jsonl",
      caminhoManifesto: "manifesto.json",
      analisarComManifesto,
      registrarInfo,
    });

    expect(codigo).toBe(1);

    const relatorio = JSON.parse(registrarInfo.mock.calls[0][0]);

    expect(relatorio.completude.problemas).toContainEqual({
      tipo: "MISSING_EXECUTION",
      executionId: "550e8400-e29b-41d4-a716-446655440001",
    });
  });
});

// ==================================================
// VALIDAÇÃO PERMANENTE DOS ARGUMENTOS DA CLI
// ETAPA 47.172.38.6.5
// ==================================================

describe("Validação dos argumentos da CLI operacional", () => {
  const LOGS = "logs/reconciliacao.jsonl";
  const MANIFESTO = "manifestos/execucoes.json";
  const REFERENCIA = "2026-11-26T20:45:00.000Z";

  function argumentosOperacionais(referencia = REFERENCIA) {
    return [LOGS, MANIFESTO, "--operational", "--reference", referencia];
  }

  // ==============================================
  // 1. ARGUMENTOS VÁLIDOS
  // ==============================================

  describe("Argumentos válidos", () => {
    it("interpreta o modo simples", () => {
      const resultado = interpretarArgumentosAnaliseLogs([LOGS]);

      expect(resultado.caminho).toBe(LOGS);
      expect(resultado.caminhoManifesto).toBeUndefined();
      expect(resultado.operacional).toBe(false);
      expect(resultado.referencia).toBeUndefined();
    });

    it("interpreta o modo com manifesto", () => {
      const resultado = interpretarArgumentosAnaliseLogs([LOGS, MANIFESTO]);

      expect(resultado.caminho).toBe(LOGS);
      expect(resultado.caminhoManifesto).toBe(MANIFESTO);
      expect(resultado.operacional).toBe(false);
      expect(resultado.referencia).toBeUndefined();
    });

    it("interpreta o modo operacional completo", () => {
      const resultado = interpretarArgumentosAnaliseLogs(
        argumentosOperacionais(),
      );

      expect(resultado.caminho).toBe(LOGS);
      expect(resultado.caminhoManifesto).toBe(MANIFESTO);
      expect(resultado.operacional).toBe(true);
      expect(resultado.referencia).toBe(REFERENCIA);
    });

    it("aceita a opção operacional antes dos caminhos", () => {
      const resultado = interpretarArgumentosAnaliseLogs([
        "--operational",
        LOGS,
        MANIFESTO,
        "--reference",
        REFERENCIA,
      ]);

      expect(resultado.operacional).toBe(true);
      expect(resultado.caminho).toBe(LOGS);
      expect(resultado.caminhoManifesto).toBe(MANIFESTO);
    });

    it("aceita a referência antes da opção operacional", () => {
      const resultado = interpretarArgumentosAnaliseLogs([
        LOGS,
        MANIFESTO,
        "--reference",
        REFERENCIA,
        "--operational",
      ]);

      expect(resultado.operacional).toBe(true);
      expect(resultado.referencia).toBe(REFERENCIA);
    });

    it("preserva caminhos que possuem espaços", () => {
      const caminho = "logs/arquivo de logs.jsonl";
      const manifesto = "manifestos/arquivo de controle.json";

      const resultado = interpretarArgumentosAnaliseLogs([
        caminho,
        manifesto,
        "--operational",
        "--reference",
        REFERENCIA,
      ]);

      expect(resultado.caminho).toBe(caminho);
      expect(resultado.caminhoManifesto).toBe(manifesto);
    });

    it("preserva caminhos absolutos do Windows", () => {
      const caminho = "D:\\PROJETOS EM ANDAMENTO\\logs.jsonl";

      const manifesto = "D:\\PROJETOS EM ANDAMENTO\\manifesto.json";

      const resultado = interpretarArgumentosAnaliseLogs([
        caminho,
        manifesto,
        "--operational",
        "--reference",
        REFERENCIA,
      ]);

      expect(resultado.caminho).toBe(caminho);
      expect(resultado.caminhoManifesto).toBe(manifesto);
    });

    it("não modifica o array original de argumentos", () => {
      const argumentos = Object.freeze(argumentosOperacionais());

      const original = [...argumentos];

      interpretarArgumentosAnaliseLogs(argumentos);

      expect(argumentos).toEqual(original);
    });
  });

  // ==============================================
  // 2. ARGUMENTOS INVÁLIDOS
  // ==============================================

  describe("Argumentos inválidos", () => {
    it.each([
      ["argumentos ausentes", undefined],
      ["argumentos nulos", null],
      ["argumentos fora de um array", LOGS],
      ["array vazio", []],
      ["caminho vazio", [""]],
      ["caminho com espaços", ["   "]],
      ["argumento numérico", [123]],
      ["opção desconhecida", [LOGS, "--unknown"]],
      [
        "opção operacional duplicada",
        [...argumentosOperacionais(), "--operational"],
      ],
      [
        "referência duplicada",
        [...argumentosOperacionais(), "--reference", REFERENCIA],
      ],
      [
        "modo operacional sem manifesto",
        [LOGS, "--operational", "--reference", REFERENCIA],
      ],
      [
        "referência sem modo operacional",
        [LOGS, MANIFESTO, "--reference", REFERENCIA],
      ],
    ])("rejeita %s", (_, argumentos) => {
      expect(() => interpretarArgumentosAnaliseLogs(argumentos)).toThrow();
    });
  });

  // ==============================================
  // 3. VALIDAÇÃO TEMPORAL
  // ==============================================

  describe("Validação temporal", () => {
    it("aceita timestamp UTC com milissegundos", () => {
      const resultado = interpretarArgumentosAnaliseLogs(
        argumentosOperacionais(),
      );

      expect(resultado.referencia).toBe(REFERENCIA);
    });

    it("aceita uma data válida de ano bissexto", () => {
      const referencia = "2028-02-29T23:59:59.999Z";

      const resultado = interpretarArgumentosAnaliseLogs(
        argumentosOperacionais(referencia),
      );

      expect(resultado.referencia).toBe(referencia);
    });

    it.each([
      ["data inexistente", "2026-02-30T20:45:00.000Z"],
      ["ano não bissexto", "2026-02-29T20:45:00.000Z"],
      ["sem milissegundos", "2026-11-26T20:45:00Z"],
      ["sem indicador UTC", "2026-11-26T20:45:00.000"],
      ["com deslocamento", "2026-11-26T17:45:00.000-03:00"],
      ["hora inválida", "2026-11-26T25:45:00.000Z"],
      ["minuto inválido", "2026-11-26T20:60:00.000Z"],
      ["texto inválido", "timestamp-invalido"],
    ])("rejeita referência %s", (_, referencia) => {
      expect(() =>
        interpretarArgumentosAnaliseLogs(argumentosOperacionais(referencia)),
      ).toThrow();
    });
  });

  // ==============================================
  // 4. BLOQUEIO DE PROCESSAMENTO INDEVIDO
  // ==============================================

  describe("Bloqueio de processamento indevido", () => {
    const argumentosBase = {
      caminho: LOGS,
      caminhoManifesto: MANIFESTO,
      operacional: true,
      referencia: REFERENCIA,
    };

    it.each([
      ["caminho ausente", { caminho: undefined }],
      ["caminho vazio", { caminho: "" }],
      ["manifesto ausente", { caminhoManifesto: undefined }],
      ["manifesto vazio", { caminhoManifesto: "" }],
      ["referência ausente", { referencia: undefined }],
      ["referência inválida", { referencia: "invalida" }],
      ["modo não booleano", { operacional: "true" }],
      ["referência sem modo operacional", { operacional: false }],
    ])("bloqueia processamento com %s", async (_, alteracoes) => {
      const analisar = vi.fn();
      const analisarComManifesto = vi.fn();
      const analisarOperacional = vi.fn();

      const registrarInfo = vi.fn();
      const registrarErro = vi.fn();

      const codigo = await executarAnaliseLogs({
        ...argumentosBase,
        ...alteracoes,
        analisar,
        analisarComManifesto,
        analisarOperacional,
        registrarInfo,
        registrarErro,
      });

      expect(codigo).toBe(2);

      expect(analisar).not.toHaveBeenCalled();

      expect(analisarComManifesto).not.toHaveBeenCalled();

      expect(analisarOperacional).not.toHaveBeenCalled();

      expect(registrarInfo).not.toHaveBeenCalled();

      expect(registrarErro).toHaveBeenCalledTimes(1);
    });
  });
});

// ==================================================
// TESTES PERMANENTES DOS CÓDIGOS DE SAÍDA
// ETAPA 47.172.38.6.6
// ==================================================

describe("Códigos de saída da CLI operacional", () => {
  const LOGS = "logs/reconciliacao.jsonl";
  const MANIFESTO = "manifestos/execucoes.json";
  const REFERENCIA = "2026-11-26T20:45:00.000Z";

  const manifestoVazio = {
    schemaVersion: 1,
    expectedExecutions: [],
  };

  const manifestoPlanejado = {
    schemaVersion: 1,
    expectedExecutions: [
      {
        executionId: "550e8400-e29b-41d4-a716-446655440501",
        scheduledAt: "2026-11-26T18:00:00.000Z",
        expectedBy: "2026-11-26T18:30:00.000Z",
      },
    ],
  };

  function gerarRelatorio(
    conteudo = "",
    manifesto = manifestoVazio,
    referencia = REFERENCIA,
  ) {
    return gerarRelatorioLogsReconciliacao(conteudo, manifesto, { referencia });
  }

  function criarDependencias({
    relatorio = gerarRelatorio(),
    resultadoSimples = {
      integro: true,
      linhasInvalidas: 0,
      linhasIgnoradas: 0,
      problemas: [],
    },
    resultadoManifesto = {
      aprovado: true,
      integridade: { integro: true },
      completude: { completo: true },
      linhasInvalidas: 0,
      linhasIgnoradas: 0,
    },
  } = {}) {
    return {
      analisar: vi.fn().mockResolvedValue(resultadoSimples),

      analisarComManifesto: vi.fn().mockResolvedValue(resultadoManifesto),

      analisarOperacional: vi.fn().mockResolvedValue(relatorio),

      registrarInfo: vi.fn(),
      registrarErro: vi.fn(),
    };
  }

  function argumentosOperacionais() {
    return {
      caminho: LOGS,
      caminhoManifesto: MANIFESTO,
      operacional: true,
      referencia: REFERENCIA,
    };
  }

  function obterJSON(dependencias) {
    expect(dependencias.registrarInfo).toHaveBeenCalledTimes(1);

    return JSON.parse(dependencias.registrarInfo.mock.calls[0][0]);
  }

  // ==============================================
  // 1. CÓDIGO 0 — APROVAÇÃO
  // ==============================================

  describe("Código 0 — aprovação", () => {
    it("aprova relatório operacional vazio", async () => {
      const dependencias = criarDependencias();

      const codigo = await executarAnaliseLogs({
        ...argumentosOperacionais(),
        ...dependencias,
      });

      expect(codigo).toBe(0);
      expect(obterJSON(dependencias).aprovado).toBe(true);

      expect(dependencias.registrarErro).not.toHaveBeenCalled();
    });

    it("aprova execuções futuras", async () => {
      const referencia = "2026-11-26T17:00:00.000Z";

      const relatorio = gerarRelatorio("", manifestoPlanejado, referencia);

      const dependencias = criarDependencias({
        relatorio,
      });

      const codigo = await executarAnaliseLogs({
        ...argumentosOperacionais(),
        referencia,
        ...dependencias,
      });

      expect(codigo).toBe(0);

      expect(obterJSON(dependencias).resumo.totalAgendadas).toBe(1);
    });

    it("aprova execuções pendentes dentro do prazo", async () => {
      const referencia = "2026-11-26T18:15:00.000Z";

      const relatorio = gerarRelatorio("", manifestoPlanejado, referencia);

      const dependencias = criarDependencias({
        relatorio,
      });

      const codigo = await executarAnaliseLogs({
        ...argumentosOperacionais(),
        referencia,
        ...dependencias,
      });

      expect(codigo).toBe(0);

      expect(obterJSON(dependencias).resumo.totalPendentes).toBe(1);
    });
  });

  // ==============================================
  // 2. CÓDIGO 1 — REPROVAÇÃO
  // ==============================================

  describe("Código 1 — reprovação", () => {
    it("reprova relatório com execução vencida", async () => {
      const relatorio = gerarRelatorio("", manifestoPlanejado);

      const dependencias = criarDependencias({
        relatorio,
      });

      const codigo = await executarAnaliseLogs({
        ...argumentosOperacionais(),
        ...dependencias,
      });

      expect(codigo).toBe(1);

      const saida = obterJSON(dependencias);

      expect(saida.aprovado).toBe(false);
      expect(saida.resumo.totalVencidas).toBe(1);

      expect(dependencias.registrarErro).not.toHaveBeenCalled();
    });

    it("reprova relatório com execução atrasada", async () => {
      const evento = {
        executionId: manifestoPlanejado.expectedExecutions[0].executionId,
        event: "REFUND_RECONCILIATION_COMPLETED",
        status: "SUCCESS",
        exitCode: 0,
        timestamp: "2026-11-26T18:40:00.000Z",
        summary: {},
      };

      const alerta = {
        source: "refund-reconciliation",
        executionId: evento.executionId,
        event: evento.event,
        timestamp: evento.timestamp,
        severity: "INFO",
        requiresAttention: false,
        message: "Alerta simulado",
      };

      const conteudo = [evento, alerta]
        .map((registro) => JSON.stringify(registro))
        .join("\n");

      const relatorio = gerarRelatorio(conteudo, manifestoPlanejado);

      const dependencias = criarDependencias({
        relatorio,
      });

      const codigo = await executarAnaliseLogs({
        ...argumentosOperacionais(),
        ...dependencias,
      });

      expect(codigo).toBe(1);

      expect(obterJSON(dependencias).resumo.totalAtrasadas).toBe(1);
    });

    it("reprova linhas JSONL inválidas", async () => {
      const relatorio = gerarRelatorio("{json-invalido");

      const dependencias = criarDependencias({
        relatorio,
      });

      const codigo = await executarAnaliseLogs({
        ...argumentosOperacionais(),
        ...dependencias,
      });

      expect(codigo).toBe(1);

      const saida = obterJSON(dependencias);

      expect(saida.aprovado).toBe(false);
      expect(saida.analise.operacional.aprovado).toBe(true);
      expect(saida.resumo.linhasInvalidas).toBe(1);
    });

    it("preserva os diagnósticos do relatório reprovado", async () => {
      const relatorio = gerarRelatorio("", manifestoPlanejado);

      const dependencias = criarDependencias({
        relatorio,
      });

      const codigo = await executarAnaliseLogs({
        ...argumentosOperacionais(),
        ...dependencias,
      });

      expect(codigo).toBe(1);

      const saida = obterJSON(dependencias);

      expect(saida.diagnosticos).toEqual(relatorio.diagnosticos);

      expect(saida.diagnosticos.porTipo.OVERDUE).toBe(1);

      expect(saida.diagnosticos.porTipo.MISSING_EXECUTION).toBe(1);
    });
  });

  // ==============================================
  // 3. CÓDIGO 2 — FALHAS DE PROCESSAMENTO
  // ==============================================

  describe("Código 2 — falhas de processamento", () => {
    it.each([
      ["falha de leitura", new Error("ENOENT: arquivo inexistente")],
      ["manifesto JSON inválido", new SyntaxError("JSON inválido")],
      [
        "manifesto estruturalmente inválido",
        new TypeError("Manifesto inválido"),
      ],
    ])("retorna código 2 para %s", async (_, erro) => {
      const dependencias = criarDependencias();

      dependencias.analisarOperacional.mockRejectedValueOnce(erro);

      const codigo = await executarAnaliseLogs({
        ...argumentosOperacionais(),
        ...dependencias,
      });

      expect(codigo).toBe(2);

      expect(dependencias.registrarInfo).not.toHaveBeenCalled();

      expect(dependencias.registrarErro).toHaveBeenCalledTimes(1);

      expect(dependencias.registrarErro).toHaveBeenCalledWith(
        `Falha ao analisar logs: ${erro.message}`,
      );

      expect(dependencias.analisar).not.toHaveBeenCalled();

      expect(dependencias.analisarComManifesto).not.toHaveBeenCalled();
    });
  });

  // ==============================================
  // 4. SELEÇÃO DOS ANALISADORES
  // ==============================================

  describe("Seleção dos analisadores", () => {
    it("utiliza exclusivamente o analisador simples", async () => {
      const dependencias = criarDependencias();

      const codigo = await executarAnaliseLogs({
        caminho: LOGS,
        ...dependencias,
      });

      expect(codigo).toBe(0);

      expect(dependencias.analisar).toHaveBeenCalledExactlyOnceWith(LOGS);

      expect(dependencias.analisarComManifesto).not.toHaveBeenCalled();

      expect(dependencias.analisarOperacional).not.toHaveBeenCalled();
    });

    it("utiliza exclusivamente o analisador com manifesto", async () => {
      const dependencias = criarDependencias();

      const codigo = await executarAnaliseLogs({
        caminho: LOGS,
        caminhoManifesto: MANIFESTO,
        ...dependencias,
      });

      expect(codigo).toBe(0);

      expect(dependencias.analisarComManifesto).toHaveBeenCalledExactlyOnceWith(
        LOGS,
        MANIFESTO,
      );

      expect(dependencias.analisar).not.toHaveBeenCalled();

      expect(dependencias.analisarOperacional).not.toHaveBeenCalled();
    });

    it("utiliza exclusivamente o analisador operacional", async () => {
      const dependencias = criarDependencias();

      const codigo = await executarAnaliseLogs({
        ...argumentosOperacionais(),
        ...dependencias,
      });

      expect(codigo).toBe(0);

      expect(dependencias.analisarOperacional).toHaveBeenCalledExactlyOnceWith(
        LOGS,
        MANIFESTO,
        { referencia: REFERENCIA },
      );

      expect(dependencias.analisar).not.toHaveBeenCalled();

      expect(dependencias.analisarComManifesto).not.toHaveBeenCalled();
    });
  });

  // ==============================================
  // 5. CONTRATO JSON E DETERMINISMO
  // ==============================================

  describe("Contrato JSON e determinismo", () => {
    it("preserva integralmente o relatório operacional", async () => {
      const relatorio = gerarRelatorio();

      const dependencias = criarDependencias({
        relatorio,
      });

      await executarAnaliseLogs({
        ...argumentosOperacionais(),
        ...dependencias,
      });

      expect(obterJSON(dependencias)).toEqual(relatorio);
    });

    it("preserva exatamente os oito campos do contrato", async () => {
      const dependencias = criarDependencias();

      await executarAnaliseLogs({
        ...argumentosOperacionais(),
        ...dependencias,
      });

      const saida = obterJSON(dependencias);

      expect(Object.keys(saida).sort()).toEqual(
        [
          "schemaVersion",
          "event",
          "referencia",
          "aprovado",
          "resumo",
          "indicadores",
          "diagnosticos",
          "analise",
        ].sort(),
      );

      expect(saida.schemaVersion).toBe(1);

      expect(saida.event).toBe("REFUND_RECONCILIATION_OPERATIONAL_REPORT");

      expect(saida.referencia).toBe(REFERENCIA);
    });

    it("não adiciona timestamp variável ao relatório operacional", async () => {
      const dependencias = criarDependencias();

      await executarAnaliseLogs({
        ...argumentosOperacionais(),
        ...dependencias,
      });

      expect(obterJSON(dependencias)).not.toHaveProperty("timestamp");
    });

    it("preserva o contrato JSON do modo simples", async () => {
      const dependencias = criarDependencias();

      await executarAnaliseLogs({
        caminho: LOGS,
        ...dependencias,
      });

      const saida = obterJSON(dependencias);

      expect(saida.event).toBe("REFUND_RECONCILIATION_LOG_ANALYSIS");

      expect(saida.integro).toBe(true);
      expect(typeof saida.timestamp).toBe("string");

      expect(new Date(saida.timestamp).toISOString()).toBe(saida.timestamp);
    });

    it("emite JSON operacional idêntico em chamadas repetidas", async () => {
      const dependencias = criarDependencias();

      const argumentos = {
        ...argumentosOperacionais(),
        ...dependencias,
      };

      const codigoA = await executarAnaliseLogs(argumentos);

      const codigoB = await executarAnaliseLogs(argumentos);

      expect(codigoA).toBe(0);
      expect(codigoB).toBe(0);

      expect(dependencias.registrarInfo).toHaveBeenCalledTimes(2);

      const primeira = dependencias.registrarInfo.mock.calls[0][0];

      const segunda = dependencias.registrarInfo.mock.calls[1][0];

      expect(primeira).toBe(segunda);
    });
  });
});

// ==================================================
// TESTES COMPLEMENTARES DE CONSOLIDACAO
// ETAPA 47.172.38.6.8
// ==================================================

describe("Consolidacao dos cenarios exploratorios da CLI", () => {
  const LOGS = "logs/reconciliacao.jsonl";
  const MANIFESTO = "manifestos/execucoes.json";
  const REFERENCIA = "2026-11-26T20:45:00.000Z";

  function argumentosOperacionais(referencia = REFERENCIA) {
    return [LOGS, MANIFESTO, "--operational", "--reference", referencia];
  }

  // ==============================================
  // 1. ARGUMENTOS VALIDOS COMPLEMENTARES
  // ==============================================

  describe("Argumentos validos complementares", () => {
    it("aceita opcoes intercaladas entre os caminhos", () => {
      const argumentos = [
        LOGS,
        "--operational",
        MANIFESTO,
        "--reference",
        REFERENCIA,
      ];

      const original = [...argumentos];

      expect(interpretarArgumentosAnaliseLogs(argumentos)).toEqual({
        caminho: LOGS,
        caminhoManifesto: MANIFESTO,
        operacional: true,
        referencia: REFERENCIA,
      });

      expect(argumentos).toEqual(original);
    });

    it("preserva milissegundos diferentes de zero", () => {
      const referencia = "2026-11-26T20:45:00.123Z";

      expect(
        interpretarArgumentosAnaliseLogs(argumentosOperacionais(referencia)),
      ).toEqual({
        caminho: LOGS,
        caminhoManifesto: MANIFESTO,
        operacional: true,
        referencia,
      });
    });
  });

  // ==============================================
  // 2. ARGUMENTOS INVALIDOS COMPLEMENTARES
  // ==============================================

  describe("Argumentos invalidos complementares", () => {
    it.each([
      [
        "argumentos como objeto",
        {},
        "Os argumentos devem ser fornecidos em um array.",
      ],
      ["manifesto vazio", [LOGS, ""], "Foi encontrado um argumento inválido."],
      ["manifesto nulo", [LOGS, null], "Foi encontrado um argumento inválido."],
      [
        "modo operacional sem referencia",
        [LOGS, MANIFESTO, "--operational"],
        "Informe um timestamp UTC de referência válido.",
      ],
      ["opcao curta desconhecida", [LOGS, "-x"], "Opção desconhecida: -x."],
      [
        "argumentos posicionais excedentes",
        [LOGS, MANIFESTO, "extra.json"],
        "Quantidade excessiva de argumentos posicionais.",
      ],
      [
        "referencia sem valor",
        [LOGS, MANIFESTO, "--operational", "--reference"],
        "Informe um valor para --reference.",
      ],
      [
        "referencia vazia",
        argumentosOperacionais(""),
        "Informe um valor para --reference.",
      ],
      [
        "referencia numerica",
        argumentosOperacionais(123),
        "Informe um valor para --reference.",
      ],
      [
        "opcao no lugar da referencia",
        argumentosOperacionais("--unknown"),
        "Informe um valor para --reference.",
      ],
      [
        "referencia em formato nao suportado",
        [LOGS, MANIFESTO, "--operational", `--reference=${REFERENCIA}`],
        `Opção desconhecida: --reference=${REFERENCIA}.`,
      ],
    ])("rejeita %s", (_, argumentos, mensagem) => {
      const executar = () => interpretarArgumentosAnaliseLogs(argumentos);

      expect(executar).toThrow(TypeError);
      expect(executar).toThrow(mensagem);
    });
  });

  // ==============================================
  // 3. LIMITES TEMPORAIS COMPLEMENTARES
  // ==============================================

  describe("Limites temporais complementares", () => {
    it.each([
      ["somente data", "2026-11-26"],
      ["offset UTC nao canonico", "2026-11-26T20:45:00.000+00:00"],
      ["mes inexistente", "2026-13-26T20:45:00.000Z"],
      ["segundo invalido", "2026-11-26T20:45:60.000Z"],
      ["espaco antes da referencia", ` ${REFERENCIA}`],
      ["espaco depois da referencia", `${REFERENCIA} `],
      ["quebra de linha", `${REFERENCIA}\n`],
      ["indicador UTC minusculo", "2026-11-26T20:45:00.000z"],
    ])("rejeita %s", (_, referencia) => {
      const executar = () =>
        interpretarArgumentosAnaliseLogs(argumentosOperacionais(referencia));

      expect(executar).toThrow(TypeError);

      expect(executar).toThrow(
        "Informe um timestamp UTC de referência válido.",
      );
    });
  });

  // ==============================================
  // 4. BLOQUEIO COMPLEMENTAR DE PROCESSAMENTO
  // ==============================================

  describe("Bloqueio complementar de processamento", () => {
    const argumentosBase = {
      caminho: LOGS,
      caminhoManifesto: MANIFESTO,
      operacional: true,
      referencia: REFERENCIA,
    };

    it.each([
      [
        "caminho numerico",
        { caminho: 123 },
        "Informe o caminho do arquivo de logs JSONL.",
      ],
      [
        "manifesto nulo",
        { caminhoManifesto: null },
        "Informe um caminho válido para o manifesto.",
      ],
      [
        "modo operacional numerico",
        { operacional: 1 },
        "O modo operacional deve ser booleano.",
      ],
      [
        "modo operacional nulo",
        { operacional: null },
        "O modo operacional deve ser booleano.",
      ],
    ])("bloqueia processamento com %s", async (_, alteracoes, mensagem) => {
      const analisar = vi.fn();
      const analisarComManifesto = vi.fn();
      const analisarOperacional = vi.fn();

      const registrarInfo = vi.fn();
      const registrarErro = vi.fn();

      const codigo = await executarAnaliseLogs({
        ...argumentosBase,
        ...alteracoes,
        analisar,
        analisarComManifesto,
        analisarOperacional,
        registrarInfo,
        registrarErro,
      });

      expect(codigo).toBe(2);

      expect(analisar).not.toHaveBeenCalled();

      expect(analisarComManifesto).not.toHaveBeenCalled();

      expect(analisarOperacional).not.toHaveBeenCalled();

      expect(registrarInfo).not.toHaveBeenCalled();

      expect(registrarErro).toHaveBeenCalledExactlyOnceWith(mensagem);
    });
  });
});

// ==================================================
// ETAPA 47.172.39.7.5
// TESTES UNITÁRIOS DA CLI DE EXPORTAÇÃO OPERACIONAL
// ==================================================

describe("Exportação operacional pela CLI", () => {
  const REFERENCIA_EXPORTACAO = "2026-11-26T20:45:00.000Z";

  const LOGS = "logs/reconciliacao.jsonl";

  const MANIFESTO = "manifesto.json";

  const SAIDA = "reports/relatorio.json";

  function argumentosBase() {
    return [
      LOGS,
      MANIFESTO,
      "--operational",
      "--reference",
      REFERENCIA_EXPORTACAO,
    ];
  }

  function criarRelatorioExportacao(aprovado = true) {
    return gerarRelatorioLogsReconciliacao(
      "",
      {
        schemaVersion: 1,

        expectedExecutions: aprovado
          ? []
          : [
              {
                executionId: "550e8400-e29b-41d4-a716-446655440901",

                scheduledAt: "2026-11-26T18:00:00.000Z",

                expectedBy: "2026-11-26T18:30:00.000Z",
              },
            ],
      },
      {
        referencia: REFERENCIA_EXPORTACAO,
      },
    );
  }

  function criarContextoExportacao(aprovado = true) {
    const relatorio = criarRelatorioExportacao(aprovado);

    const dependencias = {
      caminho: LOGS,

      caminhoManifesto: MANIFESTO,

      operacional: true,

      referencia: REFERENCIA_EXPORTACAO,

      caminhoSaida: SAIDA,

      analisar: vi.fn(),

      analisarComManifesto: vi.fn(),

      analisarOperacional: vi.fn().mockResolvedValue(relatorio),

      exportar: vi.fn().mockResolvedValue({
        caminho: SAIDA,
        bytesEscritos: 100,
      }),

      registrarInfo: vi.fn(),

      registrarErro: vi.fn(),
    };

    return {
      relatorio,
      dependencias,
    };
  }

  // ==================================================
  // GRUPO 1 - ARGUMENTOS VÁLIDOS (10 TESTES)
  // ==================================================

  describe("Argumentos válidos de exportação", () => {
    it("interpreta a opção --output", () => {
      const resultado = interpretarArgumentosAnaliseLogs([
        ...argumentosBase(),
        "--output",
        SAIDA,
      ]);

      expect(resultado).toEqual({
        caminho: LOGS,
        caminhoManifesto: MANIFESTO,
        operacional: true,
        referencia: REFERENCIA_EXPORTACAO,
        caminhoSaida: SAIDA,
      });
    });

    it("aceita --output antes dos posicionais", () => {
      const resultado = interpretarArgumentosAnaliseLogs([
        "--output",
        SAIDA,
        ...argumentosBase(),
      ]);

      expect(resultado.caminhoSaida).toBe(SAIDA);
    });

    it("aceita --output entre os posicionais", () => {
      const resultado = interpretarArgumentosAnaliseLogs([
        LOGS,
        "--output",
        SAIDA,
        MANIFESTO,
        "--operational",
        "--reference",
        REFERENCIA_EXPORTACAO,
      ]);

      expect(resultado.caminho).toBe(LOGS);
      expect(resultado.caminhoManifesto).toBe(MANIFESTO);
      expect(resultado.caminhoSaida).toBe(SAIDA);
    });

    it.each([
      "relatorio.json",
      "./reports/relatorio.json",
      "reports/relatorio.JSON",
      "reports/relatorio.JsOn",
      "reports/relatório operacional.json",
      "C:/reports/relatorio.json",
    ])("aceita o caminho %s", (caminho) => {
      const resultado = interpretarArgumentosAnaliseLogs([
        ...argumentosBase(),
        "--output",
        caminho,
      ]);

      expect(resultado.caminhoSaida).toBe(caminho);
    });

    it("preserva o contrato sem a opção --output", () => {
      const resultado = interpretarArgumentosAnaliseLogs(argumentosBase());

      expect(resultado).toEqual({
        caminho: LOGS,
        caminhoManifesto: MANIFESTO,
        operacional: true,
        referencia: REFERENCIA_EXPORTACAO,
      });

      expect(resultado).not.toHaveProperty("caminhoSaida");
    });
  });

  // ==================================================
  // GRUPO 2 - ARGUMENTOS INVÁLIDOS (16 TESTES)
  // ==================================================

  describe("Argumentos inválidos de exportação", () => {
    it.each([
      ["valor ausente", ["--output"]],
      ["valor vazio", ["--output", ""]],
      ["somente espaços", ["--output", "   "]],
      ["valor nulo", ["--output", null]],
      ["valor numérico", ["--output", 123]],
      ["valor booleano", ["--output", true]],
      ["outra opção", ["--output", "--operational"]],
      ["extensão TXT", ["--output", "relatorio.txt"]],
      ["extensão JSONL", ["--output", "relatorio.jsonl"]],
      ["sem extensão", ["--output", "relatorio"]],
      ["caractere nulo", ["--output", "relatorio\0.json"]],
      ["opção duplicada", ["--output", SAIDA, "--output", "outro.json"]],
    ])("rejeita %s", (_, argumentos) => {
      expect(() =>
        interpretarArgumentosAnaliseLogs([...argumentosBase(), ...argumentos]),
      ).toThrow(TypeError);
    });

    it("rejeita exportação sem modo operacional", () => {
      expect(() =>
        interpretarArgumentosAnaliseLogs([LOGS, "--output", SAIDA]),
      ).toThrow("A exportação exige o modo operacional.");
    });

    it("rejeita exportação com manifesto sem modo operacional", () => {
      expect(() =>
        interpretarArgumentosAnaliseLogs([LOGS, MANIFESTO, "--output", SAIDA]),
      ).toThrow("A exportação exige o modo operacional.");
    });

    it("rejeita exportação operacional sem referência", () => {
      expect(() =>
        interpretarArgumentosAnaliseLogs([
          LOGS,
          MANIFESTO,
          "--operational",
          "--output",
          SAIDA,
        ]),
      ).toThrow("Informe um timestamp UTC de referência válido.");
    });

    it("rejeita exportação operacional sem manifesto", () => {
      expect(() =>
        interpretarArgumentosAnaliseLogs([
          LOGS,
          "--operational",
          "--reference",
          REFERENCIA_EXPORTACAO,
          "--output",
          SAIDA,
        ]),
      ).toThrow("O modo operacional exige um manifesto.");
    });
  });

  // ==================================================
  // GRUPO 3 - INTEGRAÇÃO COM O EXPORTADOR (10 TESTES)
  // ==================================================

  describe("Integração com o exportador", () => {
    it("retorna código 0 após exportação aprovada", async () => {
      const { dependencias } = criarContextoExportacao();

      expect(await executarAnaliseLogs(dependencias)).toBe(0);
    });

    it("retorna código 1 após exportação reprovada", async () => {
      const { dependencias } = criarContextoExportacao(false);

      expect(await executarAnaliseLogs(dependencias)).toBe(1);
    });

    it("encaminha os argumentos corretos ao analisador", async () => {
      const { dependencias } = criarContextoExportacao();

      await executarAnaliseLogs(dependencias);

      expect(dependencias.analisarOperacional).toHaveBeenCalledWith(
        LOGS,
        MANIFESTO,
        {
          referencia: REFERENCIA_EXPORTACAO,
        },
      );
    });

    it("encaminha o relatório e o destino ao exportador", async () => {
      const { dependencias, relatorio } = criarContextoExportacao();

      await executarAnaliseLogs(dependencias);

      expect(dependencias.exportar).toHaveBeenCalledWith(relatorio, SAIDA);

      expect(dependencias.exportar.mock.calls[0][0]).toBe(relatorio);
    });

    it("executa a exportação somente uma vez", async () => {
      const { dependencias } = criarContextoExportacao();

      await executarAnaliseLogs(dependencias);

      expect(dependencias.exportar).toHaveBeenCalledOnce();
    });

    it("publica somente o JSON do relatório", async () => {
      const { dependencias, relatorio } = criarContextoExportacao();

      await executarAnaliseLogs(dependencias);

      expect(dependencias.registrarInfo).toHaveBeenCalledExactlyOnceWith(
        JSON.stringify(relatorio, null, 2),
      );
    });

    it("não registra erros após exportação bem-sucedida", async () => {
      const { dependencias } = criarContextoExportacao();

      await executarAnaliseLogs(dependencias);

      expect(dependencias.registrarErro).not.toHaveBeenCalled();
    });

    it("respeita a ordem de análise, exportação e publicação", async () => {
      const { dependencias } = criarContextoExportacao();

      await executarAnaliseLogs(dependencias);

      const ordemAnalise =
        dependencias.analisarOperacional.mock.invocationCallOrder[0];

      const ordemExportacao = dependencias.exportar.mock.invocationCallOrder[0];

      const ordemPublicacao =
        dependencias.registrarInfo.mock.invocationCallOrder[0];

      expect(ordemAnalise).toBeLessThan(ordemExportacao);

      expect(ordemExportacao).toBeLessThan(ordemPublicacao);
    });

    it("aguarda a conclusão da exportação antes de publicar", async () => {
      const { dependencias } = criarContextoExportacao();

      let concluirExportacao;
      let sinalizarInicio;

      const iniciouExportacao = new Promise((resolve) => {
        sinalizarInicio = resolve;
      });

      dependencias.exportar.mockImplementation(
        () =>
          new Promise((resolve) => {
            concluirExportacao = resolve;
            sinalizarInicio();
          }),
      );

      const execucao = executarAnaliseLogs(dependencias);

      await iniciouExportacao;

      try {
        expect(dependencias.exportar).toHaveBeenCalledOnce();

        expect(dependencias.registrarInfo).not.toHaveBeenCalled();
      } finally {
        concluirExportacao({
          caminho: SAIDA,
          bytesEscritos: 100,
        });
      }

      expect(await execucao).toBe(0);

      expect(dependencias.registrarInfo).toHaveBeenCalledOnce();
    });

    it("preserva o relatório original após a exportação", async () => {
      const { dependencias, relatorio } = criarContextoExportacao();

      const original = structuredClone(relatorio);

      await executarAnaliseLogs(dependencias);

      expect(relatorio).toEqual(original);
    });
  });

  // ==================================================
  // GRUPO 4 - BLOQUEIO DE PROCESSAMENTO (10 TESTES)
  // ==================================================

  describe("Bloqueio de processamento indevido", () => {
    it.each([
      ["destino vazio", { caminhoSaida: "" }],
      ["destino com espaços", { caminhoSaida: "   " }],
      ["destino nulo", { caminhoSaida: null }],
      ["destino numérico", { caminhoSaida: 123 }],
      ["destino booleano", { caminhoSaida: true }],
      ["extensão inválida", { caminhoSaida: "relatorio.txt" }],
      ["caractere nulo", { caminhoSaida: "relatorio\0.json" }],
      ["modo não operacional", { operacional: false, referencia: undefined }],
      ["referência ausente", { referencia: undefined }],
      ["manifesto ausente", { caminhoManifesto: undefined }],
    ])("bloqueia %s antes da análise", async (_, alteracoes) => {
      const { dependencias } = criarContextoExportacao();

      Object.assign(dependencias, alteracoes);

      expect(await executarAnaliseLogs(dependencias)).toBe(2);

      expect(dependencias.analisar).not.toHaveBeenCalled();

      expect(dependencias.analisarComManifesto).not.toHaveBeenCalled();

      expect(dependencias.analisarOperacional).not.toHaveBeenCalled();

      expect(dependencias.exportar).not.toHaveBeenCalled();

      expect(dependencias.registrarInfo).not.toHaveBeenCalled();

      expect(dependencias.registrarErro).toHaveBeenCalledOnce();
    });
  });

  // ==================================================
  // GRUPO 5 - FALHAS DE EXPORTAÇÃO E ANÁLISE (10 TESTES)
  // ==================================================

  describe("Falhas de exportação e análise", () => {
    it.each(["EEXIST", "EACCES", "ENOENT", "ENOSPC", "EIO", "EPERM"])(
      "retorna código 2 após falha %s",
      async (codigoErro) => {
        const { dependencias } = criarContextoExportacao();

        const erro = Object.assign(new Error(`Falha simulada: ${codigoErro}`), {
          code: codigoErro,
        });

        dependencias.exportar.mockRejectedValue(erro);

        expect(await executarAnaliseLogs(dependencias)).toBe(2);

        expect(dependencias.registrarInfo).not.toHaveBeenCalled();

        expect(dependencias.registrarErro).toHaveBeenCalledExactlyOnceWith(
          `Falha ao exportar relatório: ${erro.message}`,
        );
      },
    );

    it("prioriza código 2 sobre relatório reprovado", async () => {
      const { dependencias } = criarContextoExportacao(false);

      dependencias.exportar.mockRejectedValue(new Error("Falha na exportação"));

      expect(await executarAnaliseLogs(dependencias)).toBe(2);

      expect(dependencias.registrarInfo).not.toHaveBeenCalled();
    });

    it("trata AggregateError durante a exportação", async () => {
      const { dependencias } = criarContextoExportacao();

      const erro = new AggregateError(
        [new Error("Falha de escrita"), new Error("Falha de remoção")],
        "Falha na exportação ou na limpeza do arquivo.",
      );

      dependencias.exportar.mockRejectedValue(erro);

      expect(await executarAnaliseLogs(dependencias)).toBe(2);

      expect(dependencias.registrarErro).toHaveBeenCalledExactlyOnceWith(
        `Falha ao exportar relatório: ${erro.message}`,
      );

      expect(dependencias.registrarInfo).not.toHaveBeenCalled();
    });

    it("não exporta quando a análise operacional falha", async () => {
      const { dependencias } = criarContextoExportacao();

      dependencias.analisarOperacional.mockRejectedValue(
        new Error("Falha de análise simulada"),
      );

      expect(await executarAnaliseLogs(dependencias)).toBe(2);

      expect(dependencias.exportar).not.toHaveBeenCalled();

      expect(dependencias.registrarInfo).not.toHaveBeenCalled();

      expect(dependencias.registrarErro).toHaveBeenCalledExactlyOnceWith(
        "Falha ao analisar logs: Falha de análise simulada",
      );
    });

    it("não exporta quando a serialização inicial falha", async () => {
      const { dependencias, relatorio } = criarContextoExportacao();

      dependencias.analisarOperacional.mockResolvedValue({
        ...relatorio,
        campoInvalido: 100n,
      });

      expect(await executarAnaliseLogs(dependencias)).toBe(2);

      expect(dependencias.exportar).not.toHaveBeenCalled();

      expect(dependencias.registrarInfo).not.toHaveBeenCalled();

      expect(dependencias.registrarErro).toHaveBeenCalledOnce();
    });
  });

  // ==================================================
  // GRUPO 6 - COMPATIBILIDADE (4 TESTES)
  // ==================================================

  describe("Compatibilidade sem exportação", () => {
    it.each([true, false])(
      "preserva modo operacional sem exportação: aprovado=%s",
      async (aprovado) => {
        const { dependencias, relatorio } = criarContextoExportacao(aprovado);

        delete dependencias.caminhoSaida;

        expect(await executarAnaliseLogs(dependencias)).toBe(aprovado ? 0 : 1);

        expect(dependencias.exportar).not.toHaveBeenCalled();

        expect(dependencias.registrarInfo).toHaveBeenCalledExactlyOnceWith(
          JSON.stringify(relatorio, null, 2),
        );
      },
    );

    it("preserva o modo simples sem exportação", async () => {
      const { dependencias } = criarContextoExportacao();

      delete dependencias.caminhoSaida;
      delete dependencias.caminhoManifesto;
      delete dependencias.referencia;

      dependencias.operacional = false;

      dependencias.analisar.mockResolvedValue(resultadoIntegro());

      expect(await executarAnaliseLogs(dependencias)).toBe(0);

      expect(dependencias.analisar).toHaveBeenCalledExactlyOnceWith(LOGS);

      expect(dependencias.exportar).not.toHaveBeenCalled();

      expect(dependencias.analisarOperacional).not.toHaveBeenCalled();
    });

    it("preserva o modo com manifesto sem exportação", async () => {
      const { dependencias } = criarContextoExportacao();

      delete dependencias.caminhoSaida;
      delete dependencias.referencia;

      dependencias.operacional = false;

      dependencias.analisarComManifesto.mockResolvedValue({
        aprovado: true,
        integridade: { integro: true },
        completude: { completo: true },
        linhasIgnoradas: 0,
        linhasInvalidas: 0,
      });

      expect(await executarAnaliseLogs(dependencias)).toBe(0);

      expect(dependencias.analisarComManifesto).toHaveBeenCalledExactlyOnceWith(
        LOGS,
        MANIFESTO,
      );

      expect(dependencias.exportar).not.toHaveBeenCalled();

      expect(dependencias.analisarOperacional).not.toHaveBeenCalled();
    });
  });
});
