
import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
} from "vitest";

import {
  mkdtemp,
  writeFile,
  readFile,
  rm,
} from "node:fs/promises";

import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  analisarArquivoLogsComAgendamentoReconciliacao,
  analisarLogsComAgendamentoReconciliacao,
} from "../src/modules/monitoring/refund-reconciliation.logs.js";

import {
  criarAlertaReconciliacao,
} from "../src/modules/monitoring/refund-reconciliation.alert.js";

const EXECUTION_ID =
  "550e8400-e29b-41d4-a716-446655440010";

const AGENDAMENTO = "2026-11-26T18:00:00.000Z";
const PRAZO = "2026-11-26T18:30:00.000Z";
const REFERENCIA = "2026-11-26T18:45:00.000Z";

function criarManifesto() {
  return {
    schemaVersion: 1,
    expectedExecutions: [
      {
        executionId: EXECUTION_ID,
        scheduledAt: AGENDAMENTO,
        expectedBy: PRAZO,
      },
    ],
  };
}

function criarRegistros(alteracoes = {}) {
  const evento = {
    executionId: EXECUTION_ID,
    event: "REFUND_RECONCILIATION_COMPLETED",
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

describe("Leitura de arquivos JSONL operacionais", () => {
  let diretorio;

  beforeEach(async () => {
    diretorio = await mkdtemp(
      join(tmpdir(), "refund-operational-"),
    );
  });

  afterEach(async () => {
    if (diretorio) {
      await rm(diretorio, {
        recursive: true,
        force: true,
      });
    }
  });

  async function criarArquivo(
    conteudo,
    nome = "reconciliacao.jsonl",
  ) {
    const caminho = join(diretorio, nome);

    await writeFile(caminho, conteudo, "utf8");

    return caminho;
  }

  function analisarArquivo(
    caminho,
    referencia = REFERENCIA,
    manifesto = criarManifesto(),
  ) {
    return analisarArquivoLogsComAgendamentoReconciliacao(
      caminho,
      manifesto,
      { referencia },
    );
  }

  describe("Leitura de arquivos válidos", () => {
    it("aprova arquivo com evento e alerta válidos", async () => {
      const caminho = await criarArquivo(
        serializar(criarRegistros()),
      );

      const resultado = await analisarArquivo(caminho);

      expect(resultado.aprovado).toBe(true);
      expect(resultado.operacional.aprovado).toBe(true);
      expect(resultado.operacional.indicadores.ON_TIME)
        .toBe(1);

      expect(resultado.linhasInvalidas).toBe(0);
      expect(resultado.linhasIgnoradas).toBe(0);
    });

    it("produz resultado idêntico à análise textual", async () => {
      const conteudo = serializar(criarRegistros());
      const manifesto = criarManifesto();

      const caminho = await criarArquivo(conteudo);

      const resultadoArquivo = await analisarArquivo(
        caminho,
        REFERENCIA,
        manifesto,
      );

      const resultadoTexto =
        analisarLogsComAgendamentoReconciliacao(
          conteudo,
          manifesto,
          { referencia: REFERENCIA },
        );

      expect(resultadoArquivo).toEqual(resultadoTexto);
    });

    it.each([
      ["LF", "\n"],
      ["CRLF", "\r\n"],
    ])(
      "aceita arquivo com separadores %s",
      async (_, separador) => {
        const caminho = await criarArquivo(
          serializar(criarRegistros(), separador),
        );

        const resultado = await analisarArquivo(caminho);

        expect(resultado.aprovado).toBe(true);
        expect(resultado.linhasInvalidas).toBe(0);
      },
    );

    it("processa caracteres UTF-8 corretamente", async () => {
      const conteudo = [
        "Iniciando reconciliação de reembolsos.",
        serializar(criarRegistros()),
        "Operação finalizada com sucesso.",
      ].join("\n");

      const caminho = await criarArquivo(conteudo);

      const resultado = await analisarArquivo(caminho);

      expect(resultado.aprovado).toBe(true);
      expect(resultado.linhasIgnoradas).toBe(2);
      expect(resultado.linhasInvalidas).toBe(0);
    });

    it("aceita nome de arquivo com espaços e acentos", async () => {
      const caminho = await criarArquivo(
        serializar(criarRegistros()),
        "relatório de reconciliação.jsonl",
      );

      const resultado = await analisarArquivo(caminho);

      expect(resultado.aprovado).toBe(true);
    });

    it("aceita arquivo com linhas vazias", async () => {
      const caminho = await criarArquivo(
        "\n\n" +
          serializar(criarRegistros()) +
          "\n\n",
      );

      const resultado = await analisarArquivo(caminho);

      expect(resultado.aprovado).toBe(true);
      expect(resultado.linhasInvalidas).toBe(0);
      expect(resultado.linhasIgnoradas).toBe(0);
    });
  });

  describe("Arquivos vazios e planejamento", () => {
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
      "classifica arquivo vazio em %s como %s",
      async (referencia, status, aprovado) => {
        const caminho = await criarArquivo("");

        const resultado = await analisarArquivo(
          caminho,
          referencia,
        );

        expect(resultado.aprovado).toBe(aprovado);

        expect(
          resultado.operacional.indicadores[status],
        ).toBe(1);

        expect(
          resultado.operacional.totalRegistrosRecebidos,
        ).toBe(0);
      },
    );

    it("exclui registros posteriores à referência", async () => {
      const caminho = await criarArquivo(
        serializar(criarRegistros()),
      );

      const resultado = await analisarArquivo(
        caminho,
        "2026-11-26T18:10:00.000Z",
      );

      expect(resultado.aprovado).toBe(true);

      expect(
        resultado.operacional.indicadores.PENDING,
      ).toBe(1);

      expect(
        resultado.operacional.totalRegistrosFuturos,
      ).toBe(2);
    });
  });

  describe("Arquivos com conteúdo problemático", () => {
    it("reprova arquivo com JSON malformado", async () => {
      const caminho = await criarArquivo(
        serializar(criarRegistros()) + "\n{",
      );

      const resultado = await analisarArquivo(caminho);

      expect(resultado.aprovado).toBe(false);
      expect(resultado.operacional.aprovado).toBe(true);
      expect(resultado.linhasInvalidas).toBe(1);
    });

    it("contabiliza múltiplas linhas inválidas", async () => {
      const caminho = await criarArquivo(
        [
          "{",
          serializar(criarRegistros()),
          "[1,",
          "Mensagem informativa",
        ].join("\n"),
      );

      const resultado = await analisarArquivo(caminho);

      expect(resultado.aprovado).toBe(false);
      expect(resultado.linhasInvalidas).toBe(2);
      expect(resultado.linhasIgnoradas).toBe(1);
    });

    it("reprova arquivo com evento sem alerta", async () => {
      const [evento] = criarRegistros();

      const caminho = await criarArquivo(
        serializar([evento]),
      );

      const resultado = await analisarArquivo(caminho);

      expect(resultado.aprovado).toBe(false);

      expect(resultado.operacional.problemas).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            origem: "INTEGRITY",
            tipo: "MISSING_ALERT",
          }),
        ]),
      );
    });

    it("reprova execução concluída após o prazo", async () => {
      const caminho = await criarArquivo(
        serializar(
          criarRegistros({
            timestamp: "2026-11-26T18:40:00.000Z",
          }),
        ),
      );

      const resultado = await analisarArquivo(caminho);

      expect(resultado.aprovado).toBe(false);
      expect(resultado.operacional.indicadores.LATE)
        .toBe(1);

      expect(
        resultado.operacional.resultados[0].atrasoMs,
      ).toBe(600000);
    });
  });

  describe("Validação de caminhos", () => {
    it.each([
      [undefined],
      [null],
      [""],
      ["   "],
      ["\t\n"],
      [123],
      [true],
      [{}],
      [[]],
    ])(
      "rejeita caminho inválido: %j",
      async (caminho) => {
        await expect(
          analisarArquivo(caminho),
        ).rejects.toThrow(TypeError);
      },
    );

    it("propaga ENOENT para arquivo inexistente", async () => {
      const caminho = join(
        diretorio,
        "arquivo-inexistente.jsonl",
      );

      await expect(
        analisarArquivo(caminho),
      ).rejects.toMatchObject({
        code: "ENOENT",
      });
    });

    it("rejeita caminho que aponta para diretório", async () => {
      await expect(
        analisarArquivo(diretorio),
      ).rejects.toThrow();
    });
  });

  describe("Validação dos argumentos operacionais", () => {
    it("propaga erro de manifesto inválido", async () => {
      const caminho = await criarArquivo("");

      await expect(
        analisarArquivo(caminho, REFERENCIA, {}),
      ).rejects.toThrow(TypeError);
    });

    it("propaga erro de referência inválida", async () => {
      const caminho = await criarArquivo("");

      await expect(
        analisarArquivo(caminho, "referencia-invalida"),
      ).rejects.toThrow(TypeError);
    });

    it("rejeita ausência de referência", async () => {
      const caminho = await criarArquivo("");

      await expect(
        analisarArquivoLogsComAgendamentoReconciliacao(
          caminho,
          criarManifesto(),
        ),
      ).rejects.toThrow(TypeError);
    });
  });

  describe("Preservação e independência dos arquivos", () => {
    it("não modifica o conteúdo original do arquivo", async () => {
      const conteudo = serializar(criarRegistros());
      const caminho = await criarArquivo(conteudo);

      const antes = await readFile(caminho);

      await analisarArquivo(caminho);

      const depois = await readFile(caminho);

      expect(depois.equals(antes)).toBe(true);
    });

    it("produz resultados determinísticos em leituras repetidas", async () => {
      const caminho = await criarArquivo(
        serializar(criarRegistros()),
      );

      const primeiro = await analisarArquivo(caminho);
      const segundo = await analisarArquivo(caminho);

      expect(segundo).toEqual(primeiro);
    });

    it("analisa arquivos diferentes simultaneamente", async () => {
      const caminhoValido = await criarArquivo(
        serializar(criarRegistros()),
        "valido.jsonl",
      );

      const caminhoVazio = await criarArquivo(
        "",
        "vazio.jsonl",
      );

      const [valido, vazio] = await Promise.all([
        analisarArquivo(caminhoValido),
        analisarArquivo(caminhoVazio),
      ]);

      expect(valido.aprovado).toBe(true);
      expect(vazio.aprovado).toBe(false);

      expect(valido.operacional.indicadores.ON_TIME)
        .toBe(1);

      expect(vazio.operacional.indicadores.OVERDUE)
        .toBe(1);
    });
  });
});
