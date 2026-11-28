import { describe, expect, it, beforeAll, afterAll } from "vitest";

import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  existsSync,
} from "node:fs";

import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

import { gerarRelatorioLogsReconciliacao } from "../src/modules/monitoring/refund-reconciliation.report.js";

// ==================================================
// TESTES DE INTEGRAÇÃO REAL DA CLI
// ETAPA 47.172.38.6.7
// ==================================================

const REFERENCIA = "2026-11-26T20:45:00.000Z";

const EXECUTION_ID = "550e8400-e29b-41d4-a716-446655440601";

const SCRIPT = fileURLToPath(
  new URL("../scripts/analyze-refund-logs.js", import.meta.url),
);

const manifestoVazio = {
  schemaVersion: 1,
  expectedExecutions: [],
};

const manifestoPlanejado = {
  schemaVersion: 1,
  expectedExecutions: [
    {
      executionId: EXECUTION_ID,
      scheduledAt: "2026-11-26T18:00:00.000Z",
      expectedBy: "2026-11-26T18:30:00.000Z",
      expectedEvent: "REFUND_RECONCILIATION_COMPLETED",
    },
  ],
};

function criarRegistros(timestamp) {
  const evento = {
    executionId: EXECUTION_ID,
    event: "REFUND_RECONCILIATION_COMPLETED",
    status: "SUCCESS",
    exitCode: 0,
    timestamp,
    summary: {},
  };

  const alerta = {
    source: "refund-reconciliation",
    executionId: evento.executionId,
    event: evento.event,
    timestamp: evento.timestamp,
    severity: "INFO",
    requiresAttention: false,
    message: "Alerta simulado de integração.",
  };

  return [evento, alerta]
    .map((registro) => JSON.stringify(registro))
    .join("\n");
}

function executarProcesso(argumentos) {
  const processo = spawnSync(process.execPath, [SCRIPT, ...argumentos], {
    encoding: "utf8",
    timeout: 10000,
    maxBuffer: 1024 * 1024,
    windowsHide: true,
    shell: false,
    env: {
      ...process.env,
      ENABLE_REFUND_RECONCILIATION: "false",
    },
  });

  expect(processo.error).toBeUndefined();
  expect(processo.signal).toBeNull();
  expect(typeof processo.status).toBe("number");

  return {
    codigo: processo.status,
    stdout: processo.stdout,
    stderr: processo.stderr,
  };
}

function argumentosOperacionais(logs, manifesto, referencia = REFERENCIA) {
  return [logs, manifesto, "--operational", "--reference", referencia];
}

function validarSaida(resultado, codigoEsperado) {
  expect(resultado.codigo).toBe(codigoEsperado);
  expect(resultado.stderr.trim()).toBe("");
  expect(resultado.stdout.trim()).not.toBe("");

  return JSON.parse(resultado.stdout);
}

function validarErro(resultado, mensagem) {
  expect(resultado.codigo).toBe(2);
  expect(resultado.stdout.trim()).toBe("");
  expect(resultado.stderr.trim()).not.toBe("");

  if (mensagem !== undefined) {
    expect(resultado.stderr).toContain(mensagem);
  }
}

describe("Integração real da CLI de análise de logs", () => {
  let diretorio;
  let arquivos;
  let originais;

  beforeAll(() => {
    diretorio = mkdtempSync(join(tmpdir(), "cyludus-cli-integracao-"));

    arquivos = {
      logsVazios: join(diretorio, "logs vazios.jsonl"),

      logsValidos: join(diretorio, "logs validos.jsonl"),

      logsAtrasados: join(diretorio, "logs atrasados.jsonl"),

      logsInvalidos: join(diretorio, "logs invalidos.jsonl"),

      manifestoVazio: join(diretorio, "manifesto vazio.json"),

      manifestoPlanejado: join(diretorio, "manifesto planejado.json"),

      manifestoInvalido: join(diretorio, "manifesto invalido.json"),

      manifestoEstruturaInvalida: join(
        diretorio,
        "manifesto estrutura invalida.json",
      ),

      inexistente: join(diretorio, "arquivo inexistente.json"),
    };

    writeFileSync(arquivos.logsVazios, "", "utf8");

    writeFileSync(
      arquivos.logsValidos,
      criarRegistros("2026-11-26T18:20:00.000Z"),
      "utf8",
    );

    writeFileSync(
      arquivos.logsAtrasados,
      criarRegistros("2026-11-26T18:40:00.000Z"),
      "utf8",
    );

    writeFileSync(arquivos.logsInvalidos, "{json-invalido", "utf8");

    writeFileSync(
      arquivos.manifestoVazio,
      JSON.stringify(manifestoVazio),
      "utf8",
    );

    writeFileSync(
      arquivos.manifestoPlanejado,
      JSON.stringify(manifestoPlanejado),
      "utf8",
    );

    writeFileSync(arquivos.manifestoInvalido, "{json-invalido", "utf8");

    writeFileSync(
      arquivos.manifestoEstruturaInvalida,
      JSON.stringify({
        schemaVersion: 999,
        expectedExecutions: [],
      }),
      "utf8",
    );

    originais = new Map();

    for (const caminho of Object.values(arquivos)) {
      if (existsSync(caminho)) {
        originais.set(caminho, readFileSync(caminho));
      }
    }
  });

  afterAll(() => {
    if (diretorio) {
      rmSync(diretorio, {
        recursive: true,
        force: true,
      });
    }
  });

  // ==============================================
  // 1. EXECUÇÃO OPERACIONAL REAL
  // ==============================================

  describe("Execução operacional real", () => {
    it("aprova manifesto vazio com código 0", () => {
      const resultado = executarProcesso(
        argumentosOperacionais(arquivos.logsVazios, arquivos.manifestoVazio),
      );

      const saida = validarSaida(resultado, 0);

      expect(saida.aprovado).toBe(true);
      expect(saida.resumo.totalPlanejadas).toBe(0);

      expect(saida.indicadores.taxaPontualidade).toBeNull();
    });

    it("aprova execução pontual com código 0", () => {
      const resultado = executarProcesso(
        argumentosOperacionais(
          arquivos.logsValidos,
          arquivos.manifestoPlanejado,
        ),
      );

      const saida = validarSaida(resultado, 0);

      expect(saida.aprovado).toBe(true);
      expect(saida.resumo.totalPontuais).toBe(1);

      expect(saida.indicadores.taxaPontualidade).toBe(100);

      expect(saida.diagnosticos.total).toBe(0);
    });

    it("reprova execução atrasada com código 1", () => {
      const resultado = executarProcesso(
        argumentosOperacionais(
          arquivos.logsAtrasados,
          arquivos.manifestoPlanejado,
        ),
      );

      const saida = validarSaida(resultado, 1);

      expect(saida.aprovado).toBe(false);
      expect(saida.resumo.totalAtrasadas).toBe(1);

      expect(saida.indicadores.taxaPontualidade).toBe(0);
    });

    it("reprova execução vencida com código 1", () => {
      const resultado = executarProcesso(
        argumentosOperacionais(
          arquivos.logsVazios,
          arquivos.manifestoPlanejado,
        ),
      );

      const saida = validarSaida(resultado, 1);

      expect(saida.aprovado).toBe(false);
      expect(saida.resumo.totalVencidas).toBe(1);

      expect(saida.indicadores.taxaVencimento).toBe(100);
    });

    it("aprova execução ainda agendada", () => {
      const resultado = executarProcesso(
        argumentosOperacionais(
          arquivos.logsVazios,
          arquivos.manifestoPlanejado,
          "2026-11-26T17:00:00.000Z",
        ),
      );

      const saida = validarSaida(resultado, 0);

      expect(saida.aprovado).toBe(true);
      expect(saida.resumo.totalAgendadas).toBe(1);
    });

    it("aprova execução pendente dentro do prazo", () => {
      const resultado = executarProcesso(
        argumentosOperacionais(
          arquivos.logsVazios,
          arquivos.manifestoPlanejado,
          "2026-11-26T18:10:00.000Z",
        ),
      );

      const saida = validarSaida(resultado, 0);

      expect(saida.aprovado).toBe(true);
      expect(saida.resumo.totalPendentes).toBe(1);
    });

    it("reprova arquivo JSONL com linhas inválidas", () => {
      const resultado = executarProcesso(
        argumentosOperacionais(arquivos.logsInvalidos, arquivos.manifestoVazio),
      );

      const saida = validarSaida(resultado, 1);

      expect(saida.aprovado).toBe(false);
      expect(saida.resumo.linhasInvalidas).toBe(1);

      expect(saida.analise.operacional.aprovado).toBe(true);
    });

    it("exclui registros posteriores à referência", () => {
      const resultado = executarProcesso(
        argumentosOperacionais(
          arquivos.logsValidos,
          arquivos.manifestoPlanejado,
          "2026-11-26T18:10:00.000Z",
        ),
      );

      const saida = validarSaida(resultado, 0);

      expect(saida.resumo.totalRegistrosRecebidos).toBe(2);

      expect(saida.resumo.totalRegistrosObservados).toBe(0);

      expect(saida.resumo.totalRegistrosFuturos).toBe(2);

      expect(saida.resumo.totalPendentes).toBe(1);
    });

    it("aceita opções antes dos argumentos posicionais", () => {
      const resultado = executarProcesso([
        "--reference",
        REFERENCIA,
        "--operational",
        arquivos.logsValidos,
        arquivos.manifestoPlanejado,
      ]);

      const saida = validarSaida(resultado, 0);

      expect(saida.aprovado).toBe(true);
      expect(saida.referencia).toBe(REFERENCIA);
    });

    it("preserva o contrato JSON operacional completo", () => {
      const resultado = executarProcesso(
        argumentosOperacionais(
          arquivos.logsValidos,
          arquivos.manifestoPlanejado,
        ),
      );

      const saida = validarSaida(resultado, 0);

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
      expect(saida).not.toHaveProperty("timestamp");
    });
  });

  // ==============================================
  // 2. FALHAS REAIS DE PROCESSAMENTO
  // ==============================================

  describe("Falhas reais de processamento", () => {
    it("retorna código 2 para logs inexistentes", () => {
      const resultado = executarProcesso(
        argumentosOperacionais(
          arquivos.inexistente,
          arquivos.manifestoPlanejado,
        ),
      );

      validarErro(resultado, "ENOENT");
    });

    it("retorna código 2 para manifesto inexistente", () => {
      const resultado = executarProcesso(
        argumentosOperacionais(arquivos.logsValidos, arquivos.inexistente),
      );

      validarErro(resultado, "ENOENT");
    });

    it("retorna código 2 para manifesto JSON inválido", () => {
      const resultado = executarProcesso(
        argumentosOperacionais(
          arquivos.logsValidos,
          arquivos.manifestoInvalido,
        ),
      );

      validarErro(resultado, "Falha ao analisar logs:");
    });

    it("retorna código 2 para manifesto estruturalmente inválido", () => {
      const resultado = executarProcesso(
        argumentosOperacionais(
          arquivos.logsValidos,
          arquivos.manifestoEstruturaInvalida,
        ),
      );

      validarErro(resultado, "Falha ao analisar logs:");
    });

    it("retorna código 2 sem argumentos", () => {
      validarErro(executarProcesso([]), "Informe o caminho");
    });

    it("rejeita modo operacional sem manifesto", () => {
      const resultado = executarProcesso([
        arquivos.logsValidos,
        "--operational",
        "--reference",
        REFERENCIA,
      ]);

      validarErro(resultado, "O modo operacional exige um manifesto");
    });

    it("rejeita modo operacional sem referência", () => {
      const resultado = executarProcesso([
        arquivos.logsValidos,
        arquivos.manifestoPlanejado,
        "--operational",
      ]);

      validarErro(resultado, "timestamp UTC de referência válido");
    });

    it("rejeita uma referência temporal inexistente", () => {
      const resultado = executarProcesso(
        argumentosOperacionais(
          arquivos.logsValidos,
          arquivos.manifestoPlanejado,
          "2026-02-30T18:00:00.000Z",
        ),
      );

      validarErro(resultado, "timestamp UTC de referência válido");
    });

    it("rejeita uma opção desconhecida", () => {
      const resultado = executarProcesso([arquivos.logsValidos, "--unknown"]);

      validarErro(resultado, "Opção desconhecida");
    });

    it("rejeita opção operacional duplicada", () => {
      const resultado = executarProcesso([
        ...argumentosOperacionais(
          arquivos.logsValidos,
          arquivos.manifestoPlanejado,
        ),
        "--operational",
      ]);

      validarErro(resultado, "mais de uma vez");
    });
  });

  // ==============================================
  // 3. COMPATIBILIDADE COM MODOS ANTERIORES
  // ==============================================

  describe("Compatibilidade com modos anteriores", () => {
    it("aprova logs íntegros no modo simples", () => {
      const resultado = executarProcesso([arquivos.logsValidos]);

      const saida = validarSaida(resultado, 0);

      expect(saida.integro).toBe(true);

      expect(saida.event).toBe("REFUND_RECONCILIATION_LOG_ANALYSIS");

      expect(typeof saida.timestamp).toBe("string");
    });

    it("reprova linhas inválidas no modo simples", () => {
      const resultado = executarProcesso([arquivos.logsInvalidos]);

      const saida = validarSaida(resultado, 1);

      expect(saida.linhasInvalidas).toBe(1);
    });

    it("retorna código 2 para logs inexistentes no modo simples", () => {
      validarErro(executarProcesso([arquivos.inexistente]), "ENOENT");
    });

    it("aprova manifesto completo no modo anterior", () => {
      const resultado = executarProcesso([
        arquivos.logsValidos,
        arquivos.manifestoPlanejado,
      ]);

      const saida = validarSaida(resultado, 0);

      expect(saida.aprovado).toBe(true);
      expect(saida.completude.completo).toBe(true);

      expect(saida.event).toBe("REFUND_RECONCILIATION_LOG_ANALYSIS");
    });

    it("reprova manifesto incompleto no modo anterior", () => {
      const resultado = executarProcesso([
        arquivos.logsVazios,
        arquivos.manifestoPlanejado,
      ]);

      const saida = validarSaida(resultado, 1);

      expect(saida.aprovado).toBe(false);
      expect(saida.completude.completo).toBe(false);
    });

    it("retorna código 2 para manifesto inexistente no modo anterior", () => {
      validarErro(
        executarProcesso([arquivos.logsValidos, arquivos.inexistente]),
        "ENOENT",
      );
    });
  });

  // ==============================================
  // 4. DETERMINISMO E PRESERVAÇÃO DOS ARQUIVOS
  // ==============================================

  describe("Determinismo e preservação dos arquivos", () => {
    it("emite JSON idêntico em processos independentes", () => {
      const argumentos = argumentosOperacionais(
        arquivos.logsValidos,
        arquivos.manifestoPlanejado,
      );

      const primeira = executarProcesso(argumentos);
      const segunda = executarProcesso(argumentos);

      validarSaida(primeira, 0);
      validarSaida(segunda, 0);

      expect(primeira.stdout).toBe(segunda.stdout);
    });

    it("produz o mesmo relatório do módulo utilizado diretamente", () => {
      const resultado = executarProcesso(
        argumentosOperacionais(
          arquivos.logsValidos,
          arquivos.manifestoPlanejado,
        ),
      );

      const saida = validarSaida(resultado, 0);

      const relatorioDireto = gerarRelatorioLogsReconciliacao(
        readFileSync(arquivos.logsValidos, "utf8"),
        manifestoPlanejado,
        { referencia: REFERENCIA },
      );

      expect(saida).toEqual(relatorioDireto);
    });

    it("preserva os arquivos de entrada byte a byte", () => {
      const resultado = executarProcesso(
        argumentosOperacionais(
          arquivos.logsValidos,
          arquivos.manifestoPlanejado,
        ),
      );

      validarSaida(resultado, 0);

      for (const [caminho, original] of originais) {
        expect(existsSync(caminho)).toBe(true);

        expect(readFileSync(caminho).equals(original)).toBe(true);
      }
    });

    it("não cria arquivos de entrada inexistentes", () => {
      expect(existsSync(arquivos.inexistente)).toBe(false);

      const resultado = executarProcesso(
        argumentosOperacionais(
          arquivos.inexistente,
          arquivos.manifestoPlanejado,
        ),
      );

      validarErro(resultado, "ENOENT");

      expect(existsSync(arquivos.inexistente)).toBe(false);
    });
  });
});
