import { describe, expect, it } from "vitest";

import {
  gerarRelatorioOperacionalReconciliacao,
  gerarRelatorioLogsReconciliacao,
  gerarRelatorioArquivoReconciliacao,
} from "../src/modules/monitoring/refund-reconciliation.report.js";

import { analisarLogsComAgendamentoReconciliacao } from "../src/modules/monitoring/refund-reconciliation.logs.js";

// ==================================================
// CONSTANTES E FUNÇÕES AUXILIARES
// ==================================================

const REFERENCIA = "2026-11-26T20:45:00.000Z";

const REFERENCIA_ANTERIOR = "2026-11-26T17:00:00.000Z";

const EVENTO_RELATORIO = "REFUND_RECONCILIATION_OPERATIONAL_REPORT";

const EVENTO_COMPLETED = "REFUND_RECONCILIATION_COMPLETED";

const ESTADOS_OPERACIONAIS = [
  "SCHEDULED",
  "PENDING",
  "ON_TIME",
  "LATE",
  "OVERDUE",
  "BEFORE_SCHEDULE",
  "INVALID_TIMESTAMP",
  "DUPLICATE_EVENT",
];

function criarExecutionId(numero) {
  return "550e8400-e29b-41d4-a716-" + String(numero).padStart(12, "0");
}

function horario(valor) {
  return `2026-11-26T${valor}:00.000Z`;
}

function criarExecucao(numero, scheduledAt = "18:00", expectedBy = "18:30") {
  return {
    executionId: criarExecutionId(numero),

    scheduledAt: horario(scheduledAt),

    expectedBy: horario(expectedBy),
  };
}

function criarManifesto(execucoes = []) {
  return {
    schemaVersion: 1,

    expectedExecutions: execucoes,
  };
}

function criarManifestoPadrao() {
  return criarManifesto([
    criarExecucao(10, "18:00", "18:30"),
    criarExecucao(11, "19:00", "19:30"),
    criarExecucao(12, "20:00", "20:30"),
    criarExecucao(13, "21:00", "21:30"),
  ]);
}

function criarEvento(numero, timestamp = horario("18:20")) {
  return {
    executionId: criarExecutionId(numero),

    event: EVENTO_COMPLETED,

    status: "SUCCESS",

    exitCode: 0,

    timestamp,

    summary: {},
  };
}

function criarAlerta(evento) {
  return {
    source: "refund-reconciliation",

    executionId: evento.executionId,

    event: evento.event,

    timestamp: evento.timestamp,

    severity: "INFO",

    requiresAttention: false,

    message: "Alerta simulado para teste.",
  };
}

function criarJSONL(registros = []) {
  return registros.map((registro) => JSON.stringify(registro)).join("\n");
}

function criarAnalise({
  manifesto = criarManifestoPadrao(),
  registros = [],
  referencia = REFERENCIA,
} = {}) {
  return analisarLogsComAgendamentoReconciliacao(
    criarJSONL(registros),
    manifesto,
    { referencia },
  );
}

function criarRelatorio(opcoes = {}) {
  return gerarRelatorioOperacionalReconciliacao(criarAnalise(opcoes));
}

// ==================================================
// TESTES PERMANENTES DO RELATÓRIO OPERACIONAL
// ==================================================

describe("Relatório consolidado da reconciliação de reembolsos", () => {
  describe("Exportações públicas", () => {
    it("exporta o gerador de relatório operacional", () => {
      expect(gerarRelatorioOperacionalReconciliacao).toBeTypeOf("function");
    });

    it("exporta o gerador de relatório JSONL", () => {
      expect(gerarRelatorioLogsReconciliacao).toBeTypeOf("function");
    });

    it("exporta o gerador de relatório por arquivo", () => {
      expect(gerarRelatorioArquivoReconciliacao).toBeTypeOf("function");
    });
  });

  describe("Contrato do relatório", () => {
    it("utiliza a versão 1 do contrato", () => {
      const relatorio = criarRelatorio();

      expect(relatorio.schemaVersion).toBe(1);
    });

    it("identifica corretamente o evento do relatório", () => {
      const relatorio = criarRelatorio();

      expect(relatorio.event).toBe(EVENTO_RELATORIO);
    });

    it("preserva a referência temporal da análise", () => {
      const relatorio = criarRelatorio();

      expect(relatorio.referencia).toBe(REFERENCIA);
    });

    it("possui exatamente os oito campos do contrato", () => {
      const relatorio = criarRelatorio();

      expect(Object.keys(relatorio).sort()).toEqual(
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
    });

    it("possui exatamente os 17 campos do resumo", () => {
      const relatorio = criarRelatorio();

      expect(Object.keys(relatorio.resumo).sort()).toEqual(
        [
          "totalPlanejadas",
          "totalAgendadas",
          "totalPendentes",
          "totalPontuais",
          "totalAtrasadas",
          "totalVencidas",
          "totalAntecipadas",
          "totalTimestampsInvalidos",
          "totalDuplicadas",
          "totalComEvidenciaTerminal",
          "totalExecucoesProblematicas",
          "totalDiagnosticos",
          "totalRegistrosRecebidos",
          "totalRegistrosObservados",
          "totalRegistrosFuturos",
          "linhasIgnoradas",
          "linhasInvalidas",
        ].sort(),
      );
    });

    it("possui exatamente os quatro indicadores percentuais", () => {
      const relatorio = criarRelatorio();

      expect(Object.keys(relatorio.indicadores).sort()).toEqual(
        [
          "taxaPontualidade",
          "taxaEvidenciaTerminal",
          "taxaExecucoesProblematicas",
          "taxaVencimento",
        ].sort(),
      );
    });

    it("possui exatamente os quatro campos de diagnóstico", () => {
      const relatorio = criarRelatorio();

      expect(Object.keys(relatorio.diagnosticos).sort()).toEqual(
        ["total", "porOrigem", "porTipo", "linhasInvalidas"].sort(),
      );
    });

    it("preserva os oito estados operacionais", () => {
      const relatorio = criarRelatorio();

      expect(
        Object.keys(relatorio.analise.operacional.indicadores).sort(),
      ).toEqual([...ESTADOS_OPERACIONAIS].sort());
    });

    it("não adiciona timestamp de geração variável", () => {
      const relatorio = criarRelatorio();

      expect(Object.hasOwn(relatorio, "timestamp")).toBe(false);
    });

    it("preserva integralmente a análise operacional", () => {
      const analise = criarAnalise();

      const relatorio = gerarRelatorioOperacionalReconciliacao(analise);

      expect(relatorio.analise).toEqual(analise);
    });

    it("permite serialização e desserialização JSON", () => {
      const relatorio = criarRelatorio();

      const serializado = JSON.stringify(relatorio);

      expect(JSON.parse(serializado)).toEqual(relatorio);
    });
  });

  describe("Aprovação do relatório", () => {
    it("aprova um manifesto vazio sem registros", () => {
      const relatorio = criarRelatorio({
        manifesto: criarManifesto(),
      });

      expect(relatorio.aprovado).toBe(true);

      expect(relatorio.resumo.totalPlanejadas).toBe(0);

      expect(relatorio.diagnosticos.total).toBe(0);
    });

    it("aprova execuções ainda agendadas", () => {
      const relatorio = criarRelatorio({
        referencia: REFERENCIA_ANTERIOR,
      });

      expect(relatorio.aprovado).toBe(true);

      expect(relatorio.resumo.totalAgendadas).toBe(4);

      expect(relatorio.resumo.totalExecucoesProblematicas).toBe(0);
    });

    it("aprova uma execução pendente dentro do prazo", () => {
      const relatorio = criarRelatorio({
        manifesto: criarManifesto([criarExecucao(1)]),

        referencia: horario("18:10"),
      });

      expect(relatorio.aprovado).toBe(true);

      expect(relatorio.resumo.totalPendentes).toBe(1);
    });

    it("aprova execução pontual com alerta consistente", () => {
      const evento = criarEvento(1);

      const relatorio = criarRelatorio({
        manifesto: criarManifesto([criarExecucao(1)]),

        registros: [evento, criarAlerta(evento)],
      });

      expect(relatorio.aprovado).toBe(true);

      expect(relatorio.resumo.totalPontuais).toBe(1);

      expect(relatorio.diagnosticos.total).toBe(0);
    });

    it("reprova execuções vencidas", () => {
      const relatorio = criarRelatorio();

      expect(relatorio.aprovado).toBe(false);

      expect(relatorio.resumo.totalVencidas).toBe(3);

      expect(relatorio.resumo.totalAgendadas).toBe(1);

      expect(relatorio.resumo.totalDiagnosticos).toBe(6);
    });

    it("reprova uma execução atrasada", () => {
      const evento = criarEvento(1, horario("18:40"));

      const relatorio = criarRelatorio({
        manifesto: criarManifesto([criarExecucao(1)]),

        registros: [evento, criarAlerta(evento)],
      });

      expect(relatorio.aprovado).toBe(false);

      expect(relatorio.resumo.totalAtrasadas).toBe(1);
    });

    it("reprova linhas JSONL inválidas mesmo com operação aprovada", () => {
      const relatorio = gerarRelatorioLogsReconciliacao(
        "{invalido",
        criarManifesto(),
        {
          referencia: REFERENCIA,
        },
      );

      expect(relatorio.aprovado).toBe(false);

      expect(relatorio.analise.operacional.aprovado).toBe(true);

      expect(relatorio.resumo.linhasInvalidas).toBe(1);

      expect(relatorio.diagnosticos.linhasInvalidas).toBe(1);

      expect(relatorio.diagnosticos.total).toBe(0);
    });

    it("preserva a aprovação mesmo com completude original pendente", () => {
      const relatorio = criarRelatorio({
        referencia: REFERENCIA_ANTERIOR,
      });

      expect(relatorio.aprovado).toBe(true);

      expect(relatorio.analise.operacional.completude.completo).toBe(false);

      expect(relatorio.analise.operacional.completude.totalAusentes).toBe(4);

      expect(relatorio.diagnosticos.total).toBe(0);
    });
  });
});

// ==================================================
// INDICADORES E ESTADOS OPERACIONAIS
// ETAPA 47.172.38.6.2
// ==================================================

function criarCenarioOitoEstados() {
  const manifesto = criarManifesto([
    criarExecucao(1, "21:00", "21:30"),
    criarExecucao(2, "20:30", "21:00"),
    criarExecucao(3, "18:00", "18:30"),
    criarExecucao(4, "18:00", "18:30"),
    criarExecucao(5, "19:00", "19:30"),
    criarExecucao(6, "19:00", "19:30"),
    criarExecucao(7, "19:00", "19:30"),
    criarExecucao(8, "19:00", "19:30"),
  ]);

  const registros = [
    criarEvento(3, horario("18:20")),
    criarEvento(4, horario("18:40")),
    criarEvento(6, horario("18:50")),
    criarEvento(7, "timestamp-invalido"),
    criarEvento(8, horario("19:10")),
    criarEvento(8, horario("19:20")),
  ];

  return criarRelatorio({
    manifesto,
    registros,
    referencia: REFERENCIA,
  });
}

function criarCenarioPercentual(
  totalPontuais,
  totalAtrasadas,
  totalVencidas = 0,
) {
  const execucoes = [];
  const registros = [];

  const total = totalPontuais + totalAtrasadas + totalVencidas;

  for (let indice = 1; indice <= total; indice++) {
    execucoes.push(criarExecucao(indice));

    if (indice > totalPontuais + totalAtrasadas) {
      continue;
    }

    const timestamp =
      indice <= totalPontuais ? horario("18:20") : horario("18:40");

    const evento = criarEvento(indice, timestamp);

    registros.push(evento, criarAlerta(evento));
  }

  return criarRelatorio({
    manifesto: criarManifesto(execucoes),
    registros,
    referencia: REFERENCIA,
  });
}

describe("Indicadores e estados do relatório operacional", () => {
  // ==============================================
  // 1. CLASSIFICAÇÃO DOS OITO ESTADOS
  // ==============================================

  describe("Classificação individual", () => {
    it.each([
      [1, "SCHEDULED", "totalAgendadas"],
      [2, "PENDING", "totalPendentes"],
      [3, "ON_TIME", "totalPontuais"],
      [4, "LATE", "totalAtrasadas"],
      [5, "OVERDUE", "totalVencidas"],
      [6, "BEFORE_SCHEDULE", "totalAntecipadas"],
      [7, "INVALID_TIMESTAMP", "totalTimestampsInvalidos"],
      [8, "DUPLICATE_EVENT", "totalDuplicadas"],
    ])("classifica execução %i como %s", (numero, estado, campoResumo) => {
      const relatorio = criarCenarioOitoEstados();

      const resultado = relatorio.analise.operacional.resultados.find(
        (item) => item.executionId === criarExecutionId(numero),
      );

      expect(resultado).toBeDefined();

      expect(resultado.status).toBe(estado);

      expect(relatorio.analise.operacional.indicadores[estado]).toBe(1);

      expect(relatorio.resumo[campoResumo]).toBe(1);
    });
  });

  // ==============================================
  // 2. CONSOLIDAÇÃO DOS CONTADORES
  // ==============================================

  describe("Consolidação dos contadores", () => {
    it("contabiliza as oito execuções planejadas", () => {
      const relatorio = criarCenarioOitoEstados();

      expect(relatorio.resumo.totalPlanejadas).toBe(8);

      expect(relatorio.analise.operacional.resultados).toHaveLength(8);
    });

    it("mantém a soma dos estados igual ao total planejado", () => {
      const relatorio = criarCenarioOitoEstados();

      const soma = Object.values(
        relatorio.analise.operacional.indicadores,
      ).reduce((total, quantidade) => total + quantidade, 0);

      expect(soma).toBe(relatorio.resumo.totalPlanejadas);
    });

    it("contabiliza cinco execuções com evidência terminal", () => {
      const relatorio = criarCenarioOitoEstados();

      expect(relatorio.resumo.totalComEvidenciaTerminal).toBe(5);
    });

    it("contabiliza cinco execuções problemáticas", () => {
      const relatorio = criarCenarioOitoEstados();

      expect(relatorio.resumo.totalExecucoesProblematicas).toBe(5);
    });

    it("diferencia execuções problemáticas de diagnósticos", () => {
      const relatorio = criarCenarioOitoEstados();

      expect(relatorio.resumo.totalExecucoesProblematicas).toBe(5);

      expect(relatorio.resumo.totalDiagnosticos).toBe(13);

      expect(relatorio.diagnosticos.total).toBe(13);
    });

    it("não contabiliza eventos duplicados como execuções distintas", () => {
      const relatorio = criarCenarioOitoEstados();

      expect(relatorio.resumo.totalDuplicadas).toBe(1);

      expect(relatorio.resumo.totalRegistrosRecebidos).toBe(6);

      expect(relatorio.resumo.totalComEvidenciaTerminal).toBe(5);
    });

    it("preserva os contadores de registros observados e futuros", () => {
      const eventoObservado = criarEvento(1, horario("18:20"));

      const eventoFuturo = criarEvento(2, horario("21:20"));

      const relatorio = criarRelatorio({
        manifesto: criarManifesto([
          criarExecucao(1),
          criarExecucao(2, "21:00", "21:30"),
        ]),

        registros: [
          eventoObservado,
          criarAlerta(eventoObservado),
          eventoFuturo,
          criarAlerta(eventoFuturo),
        ],
      });

      expect(relatorio.resumo.totalRegistrosRecebidos).toBe(4);

      expect(relatorio.resumo.totalRegistrosObservados).toBe(2);

      expect(relatorio.resumo.totalRegistrosFuturos).toBe(2);

      expect(relatorio.resumo.totalPontuais).toBe(1);

      expect(relatorio.resumo.totalAgendadas).toBe(1);

      expect(relatorio.aprovado).toBe(true);
    });

    it("preserva os contadores de linhas ignoradas e inválidas", () => {
      const conteudo = [
        "Mensagem informativa",
        JSON.stringify({
          source: "outro-modulo",
          message: "Registro externo",
        }),
        "{invalido",
      ].join("\n");

      const relatorio = gerarRelatorioLogsReconciliacao(
        conteudo,
        criarManifesto(),
        {
          referencia: REFERENCIA,
        },
      );

      expect(relatorio.resumo.linhasIgnoradas).toBe(2);

      expect(relatorio.resumo.linhasInvalidas).toBe(1);

      expect(relatorio.resumo.totalRegistrosRecebidos).toBe(0);

      expect(relatorio.aprovado).toBe(false);
    });
  });

  // ==============================================
  // 3. INDICADORES PERCENTUAIS
  // ==============================================

  describe("Indicadores percentuais", () => {
    it("retorna null quando não existem execuções planejadas", () => {
      const relatorio = criarRelatorio({
        manifesto: criarManifesto(),
      });

      expect(relatorio.indicadores).toEqual({
        taxaPontualidade: null,
        taxaEvidenciaTerminal: null,
        taxaExecucoesProblematicas: null,
        taxaVencimento: null,
      });
    });

    it("calcula indicadores de execuções futuras", () => {
      const relatorio = criarRelatorio({
        referencia: REFERENCIA_ANTERIOR,
      });

      expect(relatorio.indicadores).toEqual({
        taxaPontualidade: null,
        taxaEvidenciaTerminal: 0,
        taxaExecucoesProblematicas: 0,
        taxaVencimento: 0,
      });
    });

    it("calcula 100% de pontualidade", () => {
      const relatorio = criarCenarioPercentual(3, 0);

      expect(relatorio.indicadores).toEqual({
        taxaPontualidade: 100,
        taxaEvidenciaTerminal: 100,
        taxaExecucoesProblematicas: 0,
        taxaVencimento: 0,
      });
    });

    it("calcula 0% de pontualidade para execuções atrasadas", () => {
      const relatorio = criarCenarioPercentual(0, 3);

      expect(relatorio.indicadores).toEqual({
        taxaPontualidade: 0,
        taxaEvidenciaTerminal: 100,
        taxaExecucoesProblematicas: 100,
        taxaVencimento: 0,
      });
    });

    it("arredonda um terço para 33.33%", () => {
      const relatorio = criarCenarioPercentual(1, 2);

      expect(relatorio.indicadores).toEqual({
        taxaPontualidade: 33.33,
        taxaEvidenciaTerminal: 100,
        taxaExecucoesProblematicas: 66.67,
        taxaVencimento: 0,
      });
    });

    it("arredonda dois terços para 66.67%", () => {
      const relatorio = criarCenarioPercentual(2, 1);

      expect(relatorio.indicadores).toEqual({
        taxaPontualidade: 66.67,
        taxaEvidenciaTerminal: 100,
        taxaExecucoesProblematicas: 33.33,
        taxaVencimento: 0,
      });
    });

    it("calcula 100% de vencimento sem evidência terminal", () => {
      const relatorio = criarCenarioPercentual(0, 0, 3);

      expect(relatorio.indicadores).toEqual({
        taxaPontualidade: null,
        taxaEvidenciaTerminal: 0,
        taxaExecucoesProblematicas: 100,
        taxaVencimento: 100,
      });
    });

    it("considera duplicidade como evidência terminal problemática", () => {
      const relatorio = criarRelatorio({
        manifesto: criarManifesto([criarExecucao(1)]),

        registros: [
          criarEvento(1, horario("18:10")),
          criarEvento(1, horario("18:20")),
        ],
      });

      expect(relatorio.indicadores).toEqual({
        taxaPontualidade: null,
        taxaEvidenciaTerminal: 100,
        taxaExecucoesProblematicas: 100,
        taxaVencimento: 0,
      });
    });

    it("não penaliza execuções pendentes dentro do prazo", () => {
      const relatorio = criarRelatorio({
        manifesto: criarManifesto([criarExecucao(1)]),

        referencia: horario("18:10"),
      });

      expect(relatorio.indicadores).toEqual({
        taxaPontualidade: null,
        taxaEvidenciaTerminal: 0,
        taxaExecucoesProblematicas: 0,
        taxaVencimento: 0,
      });
    });

    it("calcula corretamente os indicadores dos oito estados", () => {
      const relatorio = criarCenarioOitoEstados();

      expect(relatorio.indicadores).toEqual({
        taxaPontualidade: 50,
        taxaEvidenciaTerminal: 62.5,
        taxaExecucoesProblematicas: 62.5,
        taxaVencimento: 12.5,
      });
    });
  });

  // ==============================================
  // 4. LIMITES TEMPORAIS
  // ==============================================

  describe("Limites temporais", () => {
    it("classifica como pendente no instante exato do agendamento", () => {
      const relatorio = criarRelatorio({
        manifesto: criarManifesto([criarExecucao(1)]),

        referencia: horario("18:00"),
      });

      expect(relatorio.resumo.totalPendentes).toBe(1);

      expect(relatorio.resumo.totalAgendadas).toBe(0);

      expect(relatorio.aprovado).toBe(true);
    });

    it("mantém a execução pendente no instante exato do prazo", () => {
      const relatorio = criarRelatorio({
        manifesto: criarManifesto([criarExecucao(1)]),

        referencia: horario("18:30"),
      });

      expect(relatorio.resumo.totalPendentes).toBe(1);

      expect(relatorio.resumo.totalVencidas).toBe(0);

      expect(relatorio.aprovado).toBe(true);
    });

    it("classifica como vencida um milissegundo após o prazo", () => {
      const relatorio = criarRelatorio({
        manifesto: criarManifesto([criarExecucao(1)]),

        referencia: "2026-11-26T18:30:00.001Z",
      });

      expect(relatorio.resumo.totalVencidas).toBe(1);

      expect(relatorio.analise.operacional.resultados[0].atrasoMs).toBe(1);

      expect(relatorio.indicadores.taxaVencimento).toBe(100);

      expect(relatorio.aprovado).toBe(false);
    });

    it("considera pontual o evento registrado no prazo exato", () => {
      const evento = criarEvento(1, horario("18:30"));

      const relatorio = criarRelatorio({
        manifesto: criarManifesto([criarExecucao(1)]),

        registros: [evento, criarAlerta(evento)],

        referencia: horario("18:30"),
      });

      expect(relatorio.resumo.totalPontuais).toBe(1);

      expect(relatorio.analise.operacional.resultados[0].atrasoMs).toBe(0);

      expect(relatorio.indicadores.taxaPontualidade).toBe(100);

      expect(relatorio.aprovado).toBe(true);
    });
  });
});

// ==================================================
// DIAGNÓSTICOS E VALIDAÇÃO ESTRUTURAL
// ETAPA 47.172.38.6.3
// ==================================================

describe("Diagnósticos e validação estrutural do relatório", () => {
  function criarAnaliseBase() {
    return structuredClone(criarCenarioOitoEstados().analise);
  }

  function validarRejeicao(alterar, mensagem) {
    const analise = criarAnaliseBase();

    alterar(analise);

    expect(() => gerarRelatorioOperacionalReconciliacao(analise)).toThrow(
      TypeError,
    );

    expect(() => gerarRelatorioOperacionalReconciliacao(analise)).toThrow(
      mensagem,
    );
  }

  // ==============================================
  // 1. CONSOLIDAÇÃO DOS DIAGNÓSTICOS
  // ==============================================

  describe("Consolidação dos diagnósticos", () => {
    it("contabiliza corretamente os 13 diagnósticos", () => {
      const relatorio = criarCenarioOitoEstados();

      expect(relatorio.diagnosticos.total).toBe(13);

      expect(relatorio.resumo.totalDiagnosticos).toBe(13);
    });

    it("agrupa corretamente os diagnósticos por origem", () => {
      const relatorio = criarCenarioOitoEstados();

      expect(relatorio.diagnosticos.porOrigem).toEqual({
        INTEGRITY: 6,
        TEMPORAL: 1,
        COMPLETENESS: 1,
        OPERATIONAL: 5,
      });
    });

    it("agrupa corretamente os diagnósticos por tipo", () => {
      const relatorio = criarCenarioOitoEstados();

      expect(relatorio.diagnosticos.porTipo).toEqual({
        BEFORE_SCHEDULE: 1,
        DUPLICATE_EVENT: 2,
        INVALID_TIMESTAMP: 2,
        LATE: 1,
        MISSING_ALERT: 5,
        MISSING_EXECUTION: 1,
        OVERDUE: 1,
      });
    });

    it("mantém a soma por origem igual ao total", () => {
      const { diagnosticos } = criarCenarioOitoEstados();

      const soma = Object.values(diagnosticos.porOrigem).reduce(
        (total, quantidade) => total + quantidade,
        0,
      );

      expect(soma).toBe(diagnosticos.total);
    });

    it("mantém a soma por tipo igual ao total", () => {
      const { diagnosticos } = criarCenarioOitoEstados();

      const soma = Object.values(diagnosticos.porTipo).reduce(
        (total, quantidade) => total + quantidade,
        0,
      );

      expect(soma).toBe(diagnosticos.total);
    });

    it("ordena deterministicamente os tipos de diagnóstico", () => {
      const { diagnosticos } = criarCenarioOitoEstados();

      const tipos = Object.keys(diagnosticos.porTipo);

      expect(tipos).toEqual([...tipos].sort());
    });

    it("preserva as quatro origens quando não existem diagnósticos", () => {
      const relatorio = criarRelatorio({
        manifesto: criarManifesto(),
      });

      expect(relatorio.diagnosticos).toEqual({
        total: 0,

        porOrigem: {
          INTEGRITY: 0,
          TEMPORAL: 0,
          COMPLETENESS: 0,
          OPERATIONAL: 0,
        },

        porTipo: {},
        linhasInvalidas: 0,
      });
    });

    it("separa linhas inválidas dos diagnósticos operacionais", () => {
      const relatorio = gerarRelatorioLogsReconciliacao(
        "{invalido\n[invalido\nMensagem comum",
        criarManifesto(),
        {
          referencia: REFERENCIA,
        },
      );

      expect(relatorio.diagnosticos.total).toBe(0);

      expect(relatorio.diagnosticos.linhasInvalidas).toBe(2);

      expect(relatorio.resumo.linhasIgnoradas).toBe(1);

      expect(relatorio.analise.operacional.aprovado).toBe(true);

      expect(relatorio.aprovado).toBe(false);
    });

    it("identifica alerta ausente sem alterar a pontualidade", () => {
      const relatorio = criarRelatorio({
        manifesto: criarManifesto([criarExecucao(1)]),

        registros: [criarEvento(1, horario("18:20"))],
      });

      expect(relatorio.diagnosticos.porTipo).toEqual({
        MISSING_ALERT: 1,
      });

      expect(relatorio.resumo.totalExecucoesProblematicas).toBe(0);

      expect(relatorio.indicadores.taxaPontualidade).toBe(100);

      expect(relatorio.aprovado).toBe(false);
    });

    it("agrupa com segurança tipos que coincidem com propriedades de objetos", () => {
      const analise = criarAnaliseBase();

      const tiposEspeciais = ["__proto__", "constructor", "toString"];

      for (const tipo of tiposEspeciais) {
        analise.operacional.problemas.push({
          origem: "OPERATIONAL",
          tipo,
          executionId: null,
          detalhe: null,
        });
      }

      analise.operacional.totalProblemas += tiposEspeciais.length;

      const relatorio = gerarRelatorioOperacionalReconciliacao(analise);

      const { porTipo } = relatorio.diagnosticos;

      for (const tipo of tiposEspeciais) {
        expect(Object.hasOwn(porTipo, tipo)).toBe(true);

        expect(porTipo[tipo]).toBe(1);
      }

      expect(Object.getPrototypeOf(porTipo)).toBe(Object.prototype);

      expect(relatorio.diagnosticos.total).toBe(16);
    });
  });

  // ==============================================
  // 2. VALIDAÇÃO DA ESTRUTURA PRINCIPAL
  // ==============================================

  describe("Validação da estrutura principal", () => {
    it.each([
      ["undefined", undefined],
      ["null", null],
      ["array", []],
      ["string", "analise"],
      ["número", 123],
    ])("rejeita análise do tipo %s", (_, valor) => {
      expect(() => gerarRelatorioOperacionalReconciliacao(valor)).toThrow(
        "Informe um resultado de análise operacional válido.",
      );
    });

    it("rejeita aprovação principal não booleana", () => {
      validarRejeicao((analise) => {
        analise.aprovado = "true";
      }, /campo aprovado deve ser booleano/);
    });

    it("rejeita resultado operacional ausente", () => {
      validarRejeicao((analise) => {
        delete analise.operacional;
      }, /resultado operacional deve ser um objeto/);
    });

    it("rejeita aprovação operacional não booleana", () => {
      validarRejeicao((analise) => {
        analise.operacional.aprovado = 1;
      }, /operacional.aprovado deve ser booleano/);
    });

    it("rejeita referência temporal inválida", () => {
      validarRejeicao((analise) => {
        analise.operacional.referencia = "2026-02-30T18:00:00.000Z";
      }, /referência operacional deve ser um timestamp UTC válido/);
    });

    it("rejeita indicadores operacionais ausentes", () => {
      validarRejeicao((analise) => {
        delete analise.operacional.indicadores;
      }, /indicadores operacionais devem ser um objeto/);
    });
  });

  // ==============================================
  // 3. VALIDAÇÃO DOS CONTADORES
  // ==============================================

  describe("Validação dos contadores", () => {
    it.each([
      ["linhasIgnoradas", -1],
      ["linhasInvalidas", 1.5],
      ["linhasInvalidas", "1"],
      ["linhasIgnoradas", NaN],
      ["linhasInvalidas", Infinity],
    ])("rejeita contador inválido em %s: %s", (campo, valor) => {
      validarRejeicao((analise) => {
        analise[campo] = valor;
      }, `Contador inválido no relatório: ${campo}.`);
    });

    it.each([
      ["totalEsperadas", -1],
      ["totalRegistrosRecebidos", 1.5],
      ["totalRegistrosObservados", "6"],
      ["totalRegistrosFuturos", Infinity],
      ["totalProblemas", Number.MAX_SAFE_INTEGER + 1],
    ])("rejeita contador operacional inválido em %s", (campo, valor) => {
      validarRejeicao((analise) => {
        analise.operacional[campo] = valor;
      }, `Contador inválido no relatório: operacional.${campo}.`);
    });
  });

  // ==============================================
  // 4. CONSISTÊNCIA INTERNA DA ANÁLISE
  // ==============================================

  describe("Consistência interna da análise", () => {
    it("rejeita indicador operacional negativo", () => {
      validarRejeicao((analise) => {
        analise.operacional.indicadores.ON_TIME = -1;
      }, /Contador inválido no relatório: operacional.indicadores.ON_TIME/);
    });

    it("rejeita soma dos estados diferente do total planejado", () => {
      validarRejeicao((analise) => {
        analise.operacional.indicadores.ON_TIME++;
      }, /soma dos indicadores não corresponde/);
    });

    it("rejeita contadores de registros inconsistentes", () => {
      validarRejeicao((analise) => {
        analise.operacional.totalRegistrosFuturos++;
      }, /contadores de registros operacionais são inconsistentes/);
    });

    it("rejeita quantidade de resultados incompatível", () => {
      validarRejeicao((analise) => {
        analise.operacional.resultados.pop();
      }, /quantidade de resultados não corresponde/);
    });

    it("rejeita estado operacional desconhecido", () => {
      validarRejeicao((analise) => {
        analise.operacional.resultados[0].status = "UNKNOWN_STATUS";
      }, /resultado operacional inválido/);
    });

    it("rejeita distribuição de indicadores incompatível com os resultados", () => {
      validarRejeicao((analise) => {
        analise.operacional.indicadores.ON_TIME++;
        analise.operacional.indicadores.LATE--;
      }, /Indicador incompatível com os resultados/);
    });

    it("rejeita quantidade inconsistente de diagnósticos", () => {
      validarRejeicao((analise) => {
        analise.operacional.totalProblemas++;
      }, /quantidade de diagnósticos é inconsistente/);
    });

    it("rejeita origem de diagnóstico desconhecida", () => {
      validarRejeicao((analise) => {
        analise.operacional.problemas[0].origem = "UNKNOWN_ORIGIN";
      }, /origem de diagnóstico inválida/);
    });

    it("rejeita tipo de diagnóstico vazio", () => {
      validarRejeicao((analise) => {
        analise.operacional.problemas[0].tipo = "   ";
      }, /tipo de diagnóstico inválido/);
    });

    it("rejeita aprovação principal incompatível com a análise operacional", () => {
      validarRejeicao((analise) => {
        analise.aprovado = true;
      }, /resultado de aprovação da análise é inconsistente/);
    });
  });
});

// ==================================================
// IMUTABILIDADE, DETERMINISMO E INTEGRAÇÃO COM ARQUIVOS
// ETAPA 47.172.38.6.4
// ==================================================

describe("Imutabilidade, determinismo e integração com arquivos", () => {
  function criarAnaliseBase() {
    return structuredClone(criarCenarioOitoEstados().analise);
  }

  function congelarProfundamente(valor) {
    if (
      valor !== null &&
      typeof valor === "object" &&
      !Object.isFrozen(valor)
    ) {
      for (const propriedade of Object.values(valor)) {
        congelarProfundamente(propriedade);
      }

      Object.freeze(valor);
    }

    return valor;
  }

  // ==============================================
  // 1. IMUTABILIDADE
  // ==============================================

  describe("Imutabilidade", () => {
    it("não modifica a análise operacional original", () => {
      const analise = criarAnaliseBase();
      const original = structuredClone(analise);

      gerarRelatorioOperacionalReconciliacao(analise);

      expect(analise).toEqual(original);
    });

    it("cria uma cópia independente da análise", () => {
      const analise = criarAnaliseBase();

      const relatorio = gerarRelatorioOperacionalReconciliacao(analise);

      expect(relatorio.analise).toEqual(analise);

      expect(relatorio.analise).not.toBe(analise);

      expect(relatorio.analise.operacional).not.toBe(analise.operacional);
    });

    it("cria cópias independentes dos resultados e problemas", () => {
      const analise = criarAnaliseBase();

      const relatorio = gerarRelatorioOperacionalReconciliacao(analise);

      expect(relatorio.analise.operacional.resultados).not.toBe(
        analise.operacional.resultados,
      );

      expect(relatorio.analise.operacional.problemas).not.toBe(
        analise.operacional.problemas,
      );

      expect(relatorio.analise.operacional.resultados[0]).not.toBe(
        analise.operacional.resultados[0],
      );
    });

    it("não modifica a análise original ao alterar o relatório", () => {
      const analise = criarAnaliseBase();
      const original = structuredClone(analise);

      const relatorio = gerarRelatorioOperacionalReconciliacao(analise);

      relatorio.analise.operacional.resultados[0].status = "ALTERADO";

      relatorio.analise.operacional.problemas.length = 0;

      expect(analise).toEqual(original);
    });

    it("preserva o relatório quando a análise original é alterada", () => {
      const analise = criarAnaliseBase();

      const relatorio = gerarRelatorioOperacionalReconciliacao(analise);

      const original = structuredClone(relatorio);

      analise.operacional.resultados[0].status = "ALTERADO";

      analise.operacional.problemas.length = 0;

      expect(relatorio).toEqual(original);
    });

    it("gera relatórios independentes entre si", () => {
      const analise = criarAnaliseBase();

      const primeiro = gerarRelatorioOperacionalReconciliacao(analise);

      const segundo = gerarRelatorioOperacionalReconciliacao(analise);

      const original = structuredClone(segundo);

      primeiro.resumo.totalPlanejadas = 999;

      primeiro.indicadores.taxaPontualidade = 999;

      primeiro.diagnosticos.porOrigem.INTEGRITY = 999;

      primeiro.analise.operacional.resultados.length = 0;

      expect(segundo).toEqual(original);
    });

    it("aceita uma análise profundamente congelada", () => {
      const analise = congelarProfundamente(criarAnaliseBase());

      const original = structuredClone(analise);

      const relatorio = gerarRelatorioOperacionalReconciliacao(analise);

      expect(relatorio.analise).toEqual(original);

      expect(analise).toEqual(original);

      expect(Object.isFrozen(analise.operacional.resultados)).toBe(true);
    });

    it("não modifica o manifesto original congelado", () => {
      const manifesto = congelarProfundamente(
        criarManifesto([criarExecucao(1)]),
      );

      const original = structuredClone(manifesto);

      const conteudo = JSON.stringify(criarEvento(1, horario("18:20")));

      const relatorio = gerarRelatorioLogsReconciliacao(conteudo, manifesto, {
        referencia: REFERENCIA,
      });

      expect(relatorio.resumo.totalPlanejadas).toBe(1);

      expect(manifesto).toEqual(original);
    });
  });

  // ==============================================
  // 2. DETERMINISMO
  // ==============================================

  describe("Determinismo", () => {
    it("gera relatórios estruturalmente idênticos", () => {
      const analise = criarAnaliseBase();

      const primeiro = gerarRelatorioOperacionalReconciliacao(analise);

      const segundo = gerarRelatorioOperacionalReconciliacao(analise);

      expect(primeiro).toEqual(segundo);
    });

    it("preserva o resultado durante 100 gerações consecutivas", () => {
      const analise = criarAnaliseBase();

      const esperado = JSON.stringify(
        gerarRelatorioOperacionalReconciliacao(analise),
      );

      for (let indice = 0; indice < 100; indice++) {
        const atual = JSON.stringify(
          gerarRelatorioOperacionalReconciliacao(analise),
        );

        expect(atual).toBe(esperado);
      }
    });

    it("gera relatórios JSONL determinísticos", () => {
      const manifesto = criarManifesto([criarExecucao(1)]);

      const conteudo = JSON.stringify(criarEvento(1, horario("18:20")));

      const primeiro = gerarRelatorioLogsReconciliacao(conteudo, manifesto, {
        referencia: REFERENCIA,
      });

      const segundo = gerarRelatorioLogsReconciliacao(conteudo, manifesto, {
        referencia: REFERENCIA,
      });

      expect(JSON.stringify(primeiro)).toBe(JSON.stringify(segundo));
    });

    it("preserva integralmente o relatório após conversão JSON", () => {
      const relatorio = criarCenarioOitoEstados();

      const convertido = JSON.parse(JSON.stringify(relatorio));

      expect(convertido).toEqual(relatorio);
    });

    it("preserva os agrupamentos ao inverter os diagnósticos", () => {
      const analise = criarAnaliseBase();

      const primeiro = gerarRelatorioOperacionalReconciliacao(analise);

      analise.operacional.problemas.reverse();

      const segundo = gerarRelatorioOperacionalReconciliacao(analise);

      expect(segundo.resumo).toEqual(primeiro.resumo);

      expect(segundo.indicadores).toEqual(primeiro.indicadores);

      expect(segundo.diagnosticos).toEqual(primeiro.diagnosticos);
    });

    it("preserva a ordem original dos problemas na análise detalhada", () => {
      const analise = criarAnaliseBase();

      analise.operacional.problemas.reverse();

      const relatorio = gerarRelatorioOperacionalReconciliacao(analise);

      expect(relatorio.analise.operacional.problemas).toEqual(
        analise.operacional.problemas,
      );

      expect(Object.keys(relatorio.diagnosticos.porTipo)).toEqual(
        Object.keys(relatorio.diagnosticos.porTipo).sort(),
      );
    });
  });

  // ==============================================
  // 3. INTEGRAÇÃO COM ARQUIVOS
  // ==============================================

  describe("Integração com arquivos JSONL", () => {
    async function comArquivoTemporario(conteudo, executar) {
      const { mkdtemp, writeFile, rm } = await import("node:fs/promises");

      const { tmpdir } = await import("node:os");

      const { join } = await import("node:path");

      const diretorio = await mkdtemp(join(tmpdir(), "cyludus-report-"));

      const caminho = join(diretorio, "logs reconciliacao.jsonl");

      try {
        await writeFile(caminho, conteudo, "utf8");

        return await executar(caminho, diretorio);
      } finally {
        await rm(diretorio, {
          recursive: true,
          force: true,
        });
      }
    }

    it("gera relatório a partir de um arquivo vazio", async () => {
      await comArquivoTemporario("", async (caminho) => {
        const relatorio = await gerarRelatorioArquivoReconciliacao(
          caminho,
          criarManifesto(),
          {
            referencia: REFERENCIA,
          },
        );

        expect(relatorio.aprovado).toBe(true);

        expect(relatorio.resumo.totalPlanejadas).toBe(0);

        expect(relatorio.diagnosticos.total).toBe(0);
      });
    });

    it("identifica execuções vencidas em arquivo vazio", async () => {
      await comArquivoTemporario("", async (caminho) => {
        const manifesto = criarManifesto([criarExecucao(1, "18:00", "18:30")]);

        const relatorio = await gerarRelatorioArquivoReconciliacao(
          caminho,
          manifesto,
          {
            referencia: REFERENCIA,
          },
        );

        expect(relatorio.aprovado).toBe(false);

        expect(relatorio.resumo.totalVencidas).toBe(1);

        expect(relatorio.indicadores.taxaVencimento).toBe(100);
      });
    });

    it("identifica evento terminal em arquivo JSONL", async () => {
      const conteudo = JSON.stringify(criarEvento(1, horario("18:20")));

      await comArquivoTemporario(conteudo, async (caminho) => {
        const relatorio = await gerarRelatorioArquivoReconciliacao(
          caminho,
          criarManifesto([criarExecucao(1)]),
          {
            referencia: REFERENCIA,
          },
        );

        expect(relatorio.resumo.totalComEvidenciaTerminal).toBe(1);

        expect(relatorio.resumo.totalRegistrosRecebidos).toBe(1);
      });
    });

    it("identifica linhas JSONL inválidas", async () => {
      await comArquivoTemporario("{invalido\n[invalido", async (caminho) => {
        const relatorio = await gerarRelatorioArquivoReconciliacao(
          caminho,
          criarManifesto(),
          {
            referencia: REFERENCIA,
          },
        );

        expect(relatorio.aprovado).toBe(false);

        expect(relatorio.resumo.linhasInvalidas).toBe(2);

        expect(relatorio.diagnosticos.linhasInvalidas).toBe(2);
      });
    });

    it("ignora linhas comuns de log", async () => {
      await comArquivoTemporario(
        "Mensagem comum\nOutra mensagem",
        async (caminho) => {
          const relatorio = await gerarRelatorioArquivoReconciliacao(
            caminho,
            criarManifesto(),
            {
              referencia: REFERENCIA,
            },
          );

          expect(relatorio.aprovado).toBe(true);

          expect(relatorio.resumo.linhasIgnoradas).toBe(2);
        },
      );
    });

    it("gera resultado idêntico ao processamento direto do JSONL", async () => {
      const manifesto = criarManifesto([criarExecucao(1)]);

      const conteudo = [
        JSON.stringify(criarEvento(1, horario("18:20"))),
        "Mensagem comum",
        "{invalido",
      ].join("\n");

      const esperado = gerarRelatorioLogsReconciliacao(conteudo, manifesto, {
        referencia: REFERENCIA,
      });

      await comArquivoTemporario(conteudo, async (caminho) => {
        const atual = await gerarRelatorioArquivoReconciliacao(
          caminho,
          manifesto,
          {
            referencia: REFERENCIA,
          },
        );

        expect(atual).toEqual(esperado);
      });
    });

    it("preserva integralmente o conteúdo do arquivo original", async () => {
      const { readFile } = await import("node:fs/promises");

      const conteudo = [
        JSON.stringify(criarEvento(1, horario("18:20"))),
        "Mensagem comum",
        "",
      ].join("\n");

      await comArquivoTemporario(conteudo, async (caminho) => {
        const antes = await readFile(caminho);

        await gerarRelatorioArquivoReconciliacao(
          caminho,
          criarManifesto([criarExecucao(1)]),
          {
            referencia: REFERENCIA,
          },
        );

        const depois = await readFile(caminho);

        expect(depois).toEqual(antes);
      });
    });

    it("rejeita um caminho vazio", async () => {
      await expect(
        gerarRelatorioArquivoReconciliacao("", criarManifesto(), {
          referencia: REFERENCIA,
        }),
      ).rejects.toThrow(TypeError);
    });

    it("rejeita um arquivo inexistente", async () => {
      const { join } = await import("node:path");

      await comArquivoTemporario("", async (_, diretorio) => {
        const inexistente = join(diretorio, "inexistente.jsonl");

        await expect(
          gerarRelatorioArquivoReconciliacao(inexistente, criarManifesto(), {
            referencia: REFERENCIA,
          }),
        ).rejects.toMatchObject({
          code: "ENOENT",
        });
      });
    });

    it("rejeita manifesto inválido durante análise por arquivo", async () => {
      await comArquivoTemporario("", async (caminho) => {
        await expect(
          gerarRelatorioArquivoReconciliacao(
            caminho,
            {
              schemaVersion: 999,
              expectedExecutions: [],
            },
            {
              referencia: REFERENCIA,
            },
          ),
        ).rejects.toThrow(TypeError);
      });
    });
  });
});
