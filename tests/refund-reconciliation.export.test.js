import { describe, expect, it, beforeEach, afterEach } from "vitest";

import {
  mkdtemp,
  readFile,
  writeFile,
  mkdir,
  stat,
  rm,
  readdir,
  link,
  symlink,
  lstat,
} from "node:fs/promises";

import { join, resolve, relative, isAbsolute } from "node:path";

import { exportarRelatorioOperacionalReconciliacao } from "../src/modules/monitoring/refund-reconciliation.export.js";

import { gerarRelatorioLogsReconciliacao } from "../src/modules/monitoring/refund-reconciliation.report.js";

// ==================================================
// ETAPA 47.172.39.7.2
// TESTES PERMANENTES DE EXPORTAÇÃO OPERACIONAL
// ==================================================

const REFERENCIA = "2026-11-26T20:45:00.000Z";

const EVENTO_RELATORIO = "REFUND_RECONCILIATION_OPERATIONAL_REPORT";

function criarRelatorio({ aprovado = true } = {}) {
  const manifesto = {
    schemaVersion: 1,

    expectedExecutions: aprovado
      ? []
      : [
          {
            executionId: "550e8400-e29b-41d4-a716-446655440701",

            scheduledAt: "2026-11-26T18:00:00.000Z",

            expectedBy: "2026-11-26T18:30:00.000Z",
          },
        ],
  };

  return gerarRelatorioLogsReconciliacao("", manifesto, {
    referencia: REFERENCIA,
  });
}

function exportar(relatorio, caminho) {
  return exportarRelatorioOperacionalReconciliacao(relatorio, caminho);
}

describe("Exportação de relatórios operacionais", () => {
  let diretorio;

  let destino;

  beforeEach(async () => {
    diretorio = await mkdtemp(join(process.cwd(), ".cyludus-export-test-"));

    destino = join(diretorio, "relatorio.json");
  });

  afterEach(async () => {
    await rm(diretorio, {
      recursive: true,
      force: true,
    });
  });

  // ==================================================
  // GRUPO 1 - CONTRATO DE EXPORTAÇÃO
  // ==================================================

  describe("Contrato de exportação", () => {
    it("exporta a função pública", () => {
      expect(exportarRelatorioOperacionalReconciliacao).toBeTypeOf("function");
    });

    it("retorna o caminho absoluto", async () => {
      const resultado = await exportar(criarRelatorio(), destino);

      expect(resultado.caminho).toBe(resolve(destino));
    });

    it("retorna somente os campos previstos", async () => {
      const resultado = await exportar(criarRelatorio(), destino);

      expect(Object.keys(resultado).sort()).toEqual([
        "bytesEscritos",
        "caminho",
      ]);
    });

    it("retorna a quantidade correta de bytes", async () => {
      const relatorio = criarRelatorio();

      const resultado = await exportar(relatorio, destino);

      const esperado = JSON.stringify(relatorio, null, 2) + "\n";

      expect(resultado.bytesEscritos).toBe(Buffer.byteLength(esperado, "utf8"));
    });

    it("retorna o tamanho real do arquivo", async () => {
      const resultado = await exportar(criarRelatorio(), destino);

      const informacoes = await stat(destino);

      expect(informacoes.size).toBe(resultado.bytesEscritos);

      expect(informacoes.isFile()).toBe(true);
    });

    it("preserva integralmente o relatório", async () => {
      const relatorio = criarRelatorio();

      await exportar(relatorio, destino);

      const conteudo = await readFile(destino, "utf8");

      expect(JSON.parse(conteudo)).toEqual(relatorio);
    });

    it("preserva a versão do relatório", async () => {
      await exportar(criarRelatorio(), destino);

      const relatorio = JSON.parse(await readFile(destino, "utf8"));

      expect(relatorio.schemaVersion).toBe(1);
    });

    it("preserva o evento do relatório", async () => {
      await exportar(criarRelatorio(), destino);

      const relatorio = JSON.parse(await readFile(destino, "utf8"));

      expect(relatorio.event).toBe(EVENTO_RELATORIO);
    });

    it("preserva a referência temporal", async () => {
      await exportar(criarRelatorio(), destino);

      const relatorio = JSON.parse(await readFile(destino, "utf8"));

      expect(relatorio.referencia).toBe(REFERENCIA);
    });

    it.each([true, false])(
      "exporta relatório com aprovado=%s",
      async (aprovado) => {
        const relatorio = criarRelatorio({
          aprovado,
        });

        expect(relatorio.aprovado).toBe(aprovado);

        await exportar(relatorio, destino);

        const salvo = JSON.parse(await readFile(destino, "utf8"));

        expect(salvo).toEqual(relatorio);

        expect(salvo.aprovado).toBe(aprovado);
      },
    );
  });

  // ==================================================
  // GRUPO 2 - SERIALIZAÇÃO E CODIFICAÇÃO
  // ==================================================

  describe("Serialização e codificação", () => {
    it("utiliza indentação de dois espaços", async () => {
      const relatorio = criarRelatorio();

      await exportar(relatorio, destino);

      expect(await readFile(destino, "utf8")).toBe(
        JSON.stringify(relatorio, null, 2) + "\n",
      );
    });

    it("adiciona quebra de linha ao final", async () => {
      await exportar(criarRelatorio(), destino);

      const conteudo = await readFile(destino, "utf8");

      expect(conteudo.endsWith("\n")).toBe(true);

      expect(conteudo.endsWith("\n\n")).toBe(false);
    });

    it("não adiciona BOM UTF-8", async () => {
      await exportar(criarRelatorio(), destino);

      const bytes = await readFile(destino);

      expect(bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(
        false,
      );
    });

    it("preserva caracteres Unicode", async () => {
      const relatorio = criarRelatorio();

      relatorio.descricao = "Reconciliação — exportação — 日本語 — 🚀";

      const resultado = await exportar(relatorio, destino);

      const conteudo = await readFile(destino, "utf8");

      expect(JSON.parse(conteudo).descricao).toBe(relatorio.descricao);

      expect(resultado.bytesEscritos).toBe(Buffer.byteLength(conteudo, "utf8"));

      expect(resultado.bytesEscritos).toBeGreaterThan(conteudo.length);
    });

    it("preserva valores JSON nulos", async () => {
      const relatorio = criarRelatorio();

      relatorio.informacaoOpcional = null;

      await exportar(relatorio, destino);

      const salvo = JSON.parse(await readFile(destino, "utf8"));

      expect(salvo.informacaoOpcional).toBeNull();
    });

    it("preserva arrays e objetos aninhados", async () => {
      const relatorio = criarRelatorio();

      relatorio.dadosComplementares = {
        itens: [1, true, null, "teste"],
        detalhes: {
          ativo: false,
          quantidade: 0,
        },
      };

      await exportar(relatorio, destino);

      const salvo = JSON.parse(await readFile(destino, "utf8"));

      expect(salvo).toEqual(relatorio);
    });

    it("gera conteúdo determinístico", async () => {
      const relatorio = criarRelatorio();

      const segundoDestino = join(diretorio, "segundo.json");

      const primeiro = await exportar(relatorio, destino);

      const segundo = await exportar(relatorio, segundoDestino);

      expect(await readFile(destino)).toEqual(await readFile(segundoDestino));

      expect(primeiro.bytesEscritos).toBe(segundo.bytesEscritos);
    });

    it("não modifica o relatório original", async () => {
      const relatorio = criarRelatorio();

      const original = structuredClone(relatorio);

      await exportar(relatorio, destino);

      expect(relatorio).toEqual(original);
    });
  });

  // ==================================================
  // GRUPO 3 - CAMINHOS VÁLIDOS
  // ==================================================

  describe("Caminhos válidos", () => {
    it("aceita caminho absoluto", async () => {
      const resultado = await exportar(criarRelatorio(), destino);

      expect(resultado.caminho).toBe(destino);
    });

    it("aceita caminho relativo", async () => {
      const caminhoRelativo = relative(process.cwd(), destino);
      expect(isAbsolute(caminhoRelativo)).toBe(false);

      const resultado = await exportar(criarRelatorio(), caminhoRelativo);

      expect(resultado.caminho).toBe(destino);
    });

    it.each([
      "relatorio operacional.json",
      "reconciliação.json",
      "relatorio.JSON",
      "relatorio.JsOn",
    ])("aceita nome de arquivo %s", async (nome) => {
      const caminho = join(diretorio, nome);

      const resultado = await exportar(criarRelatorio(), caminho);

      expect(resultado.caminho).toBe(caminho);

      expect(JSON.parse(await readFile(caminho, "utf8")).schemaVersion).toBe(1);
    });

    it("aceita subdiretório existente", async () => {
      const subdiretorio = join(diretorio, "relatorios");

      await mkdir(subdiretorio);

      const caminho = join(subdiretorio, "operacional.json");

      await exportar(criarRelatorio(), caminho);

      expect((await stat(caminho)).isFile()).toBe(true);
    });
  });

  // ==================================================
  // GRUPO 4 - CAMINHOS INVÁLIDOS
  // ==================================================

  describe("Caminhos inválidos", () => {
    it.each([
      ["undefined", undefined],
      ["null", null],
      ["número", 123],
      ["booleano", true],
      ["objeto", {}],
      ["array", []],
      ["string vazia", ""],
      ["espaços", "   "],
    ])("rejeita caminho do tipo %s", async (_nome, caminho) => {
      await expect(exportar(criarRelatorio(), caminho)).rejects.toThrow(
        TypeError,
      );

      expect(await readdir(diretorio)).toEqual([]);
    });

    it.each([
      "relatorio",
      "relatorio.txt",
      "relatorio.csv",
      "relatorio.jsonl",
      "relatorio.json.exe",
    ])("rejeita extensão inválida: %s", async (nome) => {
      await expect(
        exportar(criarRelatorio(), join(diretorio, nome)),
      ).rejects.toThrow("extensão .json");

      expect(await readdir(diretorio)).toEqual([]);
    });

    it("rejeita caractere nulo", async () => {
      await expect(
        exportar(criarRelatorio(), join(diretorio, "arquivo\0.json")),
      ).rejects.toThrow("caracteres inválidos");

      expect(await readdir(diretorio)).toEqual([]);
    });
  });

  // ==================================================
  // GRUPO 5 - SISTEMA DE ARQUIVOS
  // ==================================================

  describe("Sistema de arquivos", () => {
    it("não cria diretório pai inexistente", async () => {
      const caminho = join(diretorio, "inexistente", "relatorio.json");

      await expect(exportar(criarRelatorio(), caminho)).rejects.toMatchObject({
        code: "ENOENT",
      });

      expect(await readdir(diretorio)).toEqual([]);
    });

    it("impede sobrescrita de arquivo existente", async () => {
      await writeFile(destino, "conteúdo original", "utf8");

      await expect(exportar(criarRelatorio(), destino)).rejects.toThrow(
        "já existe",
      );

      expect(await readFile(destino, "utf8")).toBe("conteúdo original");
    });

    it("preserva arquivo existente vazio", async () => {
      await writeFile(destino, "", "utf8");

      await expect(exportar(criarRelatorio(), destino)).rejects.toThrow(
        "já existe",
      );

      expect((await stat(destino)).size).toBe(0);
    });

    it("preserva a causa original EEXIST", async () => {
      await writeFile(destino, "original");

      await expect(exportar(criarRelatorio(), destino)).rejects.toMatchObject({
        cause: {
          code: "EEXIST",
        },
      });
    });

    it("rejeita destino ocupado por diretório", async () => {
      await mkdir(destino);

      await expect(exportar(criarRelatorio(), destino)).rejects.toThrow();

      expect((await stat(destino)).isDirectory()).toBe(true);
    });

    it("rejeita arquivo utilizado como diretório pai", async () => {
      const arquivoPai = join(diretorio, "arquivo.txt");

      await writeFile(arquivoPai, "original", "utf8");

      await expect(
        exportar(criarRelatorio(), join(arquivoPai, "relatorio.json")),
      ).rejects.toThrow();

      expect(await readFile(arquivoPai, "utf8")).toBe("original");
    });
  });

  // ==================================================
  // GRUPO 6 - VALIDAÇÃO DO RELATÓRIO
  // ==================================================

  describe("Validação estrutural do relatório", () => {
    it.each([
      ["undefined", undefined],
      ["null", null],
      ["array", []],
      ["string", "relatorio"],
      ["número", 123],
      ["booleano", true],
    ])("rejeita relatório do tipo %s", async (_nome, relatorio) => {
      await expect(exportar(relatorio, destino)).rejects.toThrow(TypeError);

      expect(await readdir(diretorio)).toEqual([]);
    });

    it.each([
      ["schemaVersion", 2],
      ["schemaVersion", "1"],
      ["schemaVersion", undefined],
      ["event", "EVENTO_INVALIDO"],
      ["event", undefined],
      ["referencia", "2026-11-26"],
      ["referencia", "2026-02-30T20:45:00.000Z"],
      ["referencia", "2026-11-26T20:45:00Z"],
      ["referencia", null],
      ["aprovado", "true"],
      ["aprovado", 1],
      ["aprovado", null],
    ])("rejeita campo principal inválido: %s = %s", async (campo, valor) => {
      const relatorio = criarRelatorio();

      relatorio[campo] = valor;

      await expect(exportar(relatorio, destino)).rejects.toThrow(TypeError);

      expect(await readdir(diretorio)).toEqual([]);
    });

    it.each(["resumo", "indicadores", "diagnosticos", "analise"])(
      "rejeita campo obrigatório ausente: %s",
      async (campo) => {
        const relatorio = criarRelatorio();

        delete relatorio[campo];

        await expect(exportar(relatorio, destino)).rejects.toThrow(campo);

        expect(await readdir(diretorio)).toEqual([]);
      },
    );

    const camposObjeto = ["resumo", "indicadores", "diagnosticos", "analise"];

    const valoresInvalidos = [null, [], "invalido", 123, false];

    const casosInvalidos = camposObjeto.flatMap((campo) =>
      valoresInvalidos.map((valor) => [campo, valor]),
    );

    it.each(casosInvalidos)(
      "rejeita campo %s com valor %j",
      async (campo, valor) => {
        const relatorio = criarRelatorio();

        relatorio[campo] = valor;

        await expect(exportar(relatorio, destino)).rejects.toThrow(campo);

        expect(await readdir(diretorio)).toEqual([]);
      },
    );

    it("revalida a estrutura após serialização", async () => {
      const relatorio = criarRelatorio();

      relatorio.toJSON = () => ({
        schemaVersion: 2,
      });

      await expect(exportar(relatorio, destino)).rejects.toThrow(TypeError);

      expect(await readdir(diretorio)).toEqual([]);
    });
  });

  // ==================================================
  // GRUPO 7 - VALORES INCOMPATÍVEIS COM JSON
  // ==================================================

  describe("Valores incompatíveis com JSON", () => {
    const valoresInvalidos = [
      ["undefined", undefined],
      ["NaN", NaN],
      ["Infinity", Infinity],
      ["-Infinity", -Infinity],
      ["BigInt", 10n],
      ["function", () => {}],
      ["symbol", Symbol("teste")],
    ];

    it.each(valoresInvalidos)(
      "rejeita propriedade com valor %s",
      async (_nome, valor) => {
        const relatorio = criarRelatorio();

        relatorio.campoInvalido = valor;

        await expect(exportar(relatorio, destino)).rejects.toThrow(
          "incompatível com JSON",
        );

        expect(await readdir(diretorio)).toEqual([]);
      },
    );

    it.each(valoresInvalidos)(
      "rejeita elemento de array com valor %s",
      async (_nome, valor) => {
        const relatorio = criarRelatorio();

        relatorio.dados = [valor];

        await expect(exportar(relatorio, destino)).rejects.toThrow(
          "incompatível com JSON",
        );

        expect(await readdir(diretorio)).toEqual([]);
      },
    );

    it("rejeita referência circular", async () => {
      const relatorio = criarRelatorio();

      relatorio.circular = relatorio;

      await expect(exportar(relatorio, destino)).rejects.toThrow(TypeError);

      expect(await readdir(diretorio)).toEqual([]);
    });

    it("preserva arquivo existente após falha de serialização", async () => {
      await writeFile(destino, "arquivo original", "utf8");

      const relatorio = criarRelatorio();

      relatorio.campoInvalido = NaN;

      await expect(exportar(relatorio, destino)).rejects.toThrow(
        "incompatível com JSON",
      );

      expect(await readFile(destino, "utf8")).toBe("arquivo original");
    });

    it("permite exportação válida após falha de serialização", async () => {
      const relatorio = criarRelatorio();

      relatorio.campoInvalido = Infinity;

      await expect(exportar(relatorio, destino)).rejects.toThrow(TypeError);

      const valido = criarRelatorio();

      await exportar(valido, destino);

      expect(JSON.parse(await readFile(destino, "utf8"))).toEqual(valido);
    });
  });
});

// ==================================================
// ETAPA 47.172.39.7.3
// SEGURANÇA E CONCORRÊNCIA DA EXPORTAÇÃO
// ==================================================

describe("Segurança e concorrência da exportação operacional", () => {
  let diretorio;
  let destino;

  beforeEach(async () => {
    diretorio = await mkdtemp(join(process.cwd(), ".cyludus-export-test-"));

    destino = join(diretorio, "relatorio.json");
  });

  afterEach(async () => {
    await rm(diretorio, {
      recursive: true,
      force: true,
    });
  });

  function validarConcorrencia(resultados, quantidade) {
    const aprovados = resultados.filter(
      (resultado) => resultado.status === "fulfilled",
    );

    const rejeitados = resultados.filter(
      (resultado) => resultado.status === "rejected",
    );

    expect(aprovados).toHaveLength(1);

    expect(rejeitados).toHaveLength(quantidade - 1);

    for (const resultado of rejeitados) {
      expect(resultado.reason.message).toContain("já existe");

      expect(resultado.reason.cause?.code).toBe("EEXIST");
    }

    return aprovados[0].value;
  }

  // ==================================================
  // GRUPO 1 - CONCORRÊNCIA
  // ==================================================

  describe("Exportações concorrentes", () => {
    it.each([2, 10, 50])(
      "permite somente uma entre %i exportações simultâneas",
      async (quantidade) => {
        const relatorio = criarRelatorio();

        const resultados = await Promise.allSettled(
          Array.from({ length: quantidade }, () =>
            exportar(relatorio, destino),
          ),
        );

        const vencedor = validarConcorrencia(resultados, quantidade);

        expect(vencedor.caminho).toBe(resolve(destino));

        const conteudo = await readFile(destino, "utf8");

        expect(conteudo).toBe(JSON.stringify(relatorio, null, 2) + "\n");

        expect(vencedor.bytesEscritos).toBe(
          Buffer.byteLength(conteudo, "utf8"),
        );

        expect(await readdir(diretorio)).toEqual(["relatorio.json"]);
      },
    );

    it("preserva integralmente o relatório vencedor", async () => {
      const relatorios = Array.from({ length: 10 }, (_, indice) => ({
        ...criarRelatorio(),
        identificadorTeste: indice,
      }));

      const resultados = await Promise.allSettled(
        relatorios.map((relatorio) => exportar(relatorio, destino)),
      );

      validarConcorrencia(resultados, 10);

      const indiceVencedor = resultados.findIndex(
        (resultado) => resultado.status === "fulfilled",
      );

      const salvo = JSON.parse(await readFile(destino, "utf8"));

      expect(salvo).toEqual(relatorios[indiceVencedor]);
    });

    it("permite exportações simultâneas para destinos independentes", async () => {
      const relatorios = Array.from({ length: 10 }, (_, indice) => ({
        ...criarRelatorio(),
        identificadorTeste: indice,
      }));

      const caminhos = relatorios.map((_, indice) =>
        join(diretorio, `relatorio-${indice}.json`),
      );

      const resultados = await Promise.all(
        relatorios.map((relatorio, indice) =>
          exportar(relatorio, caminhos[indice]),
        ),
      );

      expect(resultados).toHaveLength(10);

      expect(await readdir(diretorio)).toHaveLength(10);

      for (let indice = 0; indice < 10; indice++) {
        const conteudo = await readFile(caminhos[indice], "utf8");

        expect(JSON.parse(conteudo)).toEqual(relatorios[indice]);

        expect(resultados[indice].caminho).toBe(caminhos[indice]);
      }
    });

    it("preserva o relatório original durante exportações concorrentes", async () => {
      const relatorio = criarRelatorio();

      const original = structuredClone(relatorio);

      await Promise.all(
        Array.from({ length: 10 }, (_, indice) =>
          exportar(relatorio, join(diretorio, `saida-${indice}.json`)),
        ),
      );

      expect(relatorio).toEqual(original);
    });
  });

  // ==================================================
  // GRUPO 2 - CAMINHOS EQUIVALENTES
  // ==================================================

  describe("Caminhos equivalentes", () => {
    it("bloqueia sobrescrita por caminho relativo", async () => {
      const relatorio = criarRelatorio();

      await exportar(relatorio, destino);

      const original = await readFile(destino);

      const caminhoRelativo = relative(process.cwd(), destino);
      expect(isAbsolute(caminhoRelativo)).toBe(false);

      await expect(exportar(relatorio, caminhoRelativo)).rejects.toThrow(
        "já existe",
      );

      expect(await readFile(destino)).toEqual(original);
    });

    it("bloqueia sobrescrita por segmento ponto", async () => {
      const relatorio = criarRelatorio();

      await exportar(relatorio, destino);

      const original = await readFile(destino);

      const equivalente = `${diretorio}/./relatorio.json`;

      await expect(exportar(relatorio, equivalente)).rejects.toThrow(
        "já existe",
      );

      expect(await readFile(destino)).toEqual(original);
    });

    it("bloqueia sobrescrita por segmento ponto duplo", async () => {
      const relatorio = criarRelatorio();

      await mkdir(join(diretorio, "subdiretorio"));

      await exportar(relatorio, destino);

      const original = await readFile(destino);

      const equivalente = `${diretorio}/subdiretorio/../relatorio.json`;

      await expect(exportar(relatorio, equivalente)).rejects.toThrow(
        "já existe",
      );

      expect(await readFile(destino)).toEqual(original);
    });

    it("protege destinos equivalentes durante concorrência", async () => {
      await mkdir(join(diretorio, "subdiretorio"));

      const relatorio = criarRelatorio();

      const caminhos = [
        destino,

        relative(process.cwd(), destino),

        `${diretorio}/./relatorio.json`,

        `${diretorio}/subdiretorio/../relatorio.json`,
      ];

      const resultados = await Promise.allSettled(
        caminhos.map((caminho) => exportar(relatorio, caminho)),
      );

      validarConcorrencia(resultados, caminhos.length);

      expect(JSON.parse(await readFile(destino, "utf8"))).toEqual(relatorio);
    });
  });

  // ==================================================
  // GRUPO 3 - LINKS DO SISTEMA DE ARQUIVOS
  // ==================================================

  describe("Proteção de links", () => {
    it("preserva arquivo existente acessado por hard link", async () => {
      const arquivoOriginal = join(diretorio, "original.json");

      await writeFile(arquivoOriginal, "conteúdo original protegido", "utf8");

      await link(arquivoOriginal, destino);

      const original = await readFile(arquivoOriginal);

      await expect(exportar(criarRelatorio(), destino)).rejects.toThrow(
        "já existe",
      );

      expect(await readFile(arquivoOriginal)).toEqual(original);

      expect(await readFile(destino)).toEqual(original);

      expect((await stat(arquivoOriginal)).nlink).toBeGreaterThanOrEqual(2);
    });

    it("protege link simbólico para arquivo existente", async (contexto) => {
      const arquivoOriginal = join(diretorio, "original.json");

      await writeFile(arquivoOriginal, "conteúdo protegido", "utf8");

      try {
        await symlink(arquivoOriginal, destino, "file");
      } catch (erro) {
        if (
          process.platform === "win32" &&
          ["EPERM", "EACCES"].includes(erro.code)
        ) {
          contexto.skip("Windows sem permissão para links simbólicos.");

          return;
        }

        throw erro;
      }

      const original = await readFile(arquivoOriginal);

      await expect(exportar(criarRelatorio(), destino)).rejects.toThrow();

      expect(await readFile(arquivoOriginal)).toEqual(original);

      expect((await lstat(destino)).isSymbolicLink()).toBe(true);
    });

    it("não cria arquivo apontado por link simbólico pendente", async (contexto) => {
      const inexistente = join(diretorio, "inexistente.json");

      try {
        await symlink(inexistente, destino, "file");
      } catch (erro) {
        if (
          process.platform === "win32" &&
          ["EPERM", "EACCES"].includes(erro.code)
        ) {
          contexto.skip("Windows sem permissão para links simbólicos.");

          return;
        }

        throw erro;
      }

      await expect(exportar(criarRelatorio(), destino)).rejects.toThrow();

      await expect(stat(inexistente)).rejects.toMatchObject({
        code: "ENOENT",
      });

      expect((await lstat(destino)).isSymbolicLink()).toBe(true);
    });
  });

  // ==================================================
  // GRUPO 4 - PRESERVAÇÃO DE ARQUIVOS
  // ==================================================

  describe("Preservação dos arquivos de origem", () => {
    it("preserva manifesto existente", async () => {
      const manifesto = {
        schemaVersion: 1,
        expectedExecutions: [],
      };

      const caminho = join(diretorio, "manifesto.json");

      const original = JSON.stringify(manifesto, null, 2);

      await writeFile(caminho, original, "utf8");

      await expect(exportar(criarRelatorio(), caminho)).rejects.toThrow(
        "já existe",
      );

      expect(await readFile(caminho, "utf8")).toBe(original);
    });

    it("preserva arquivo de logs JSONL", async () => {
      const caminho = join(diretorio, "reconciliacao.jsonl");

      const original = '{"event":"REGISTRO_SIMULADO"}\n';

      await writeFile(caminho, original, "utf8");

      await expect(exportar(criarRelatorio(), caminho)).rejects.toThrow(
        "extensão .json",
      );

      expect(await readFile(caminho, "utf8")).toBe(original);
    });

    it("preserva arquivo de logs com extensão JSON", async () => {
      const caminho = join(diretorio, "logs.json");

      const original = '{"event":"REGISTRO_SIMULADO"}\n';

      await writeFile(caminho, original, "utf8");

      await expect(exportar(criarRelatorio(), caminho)).rejects.toThrow(
        "já existe",
      );

      expect(await readFile(caminho, "utf8")).toBe(original);
    });

    it("preserva arquivo preexistente durante concorrência", async () => {
      const original = "arquivo preexistente";

      await writeFile(destino, original, "utf8");

      const resultados = await Promise.allSettled(
        Array.from({ length: 20 }, () => exportar(criarRelatorio(), destino)),
      );

      expect(
        resultados.every((resultado) => resultado.status === "rejected"),
      ).toBe(true);

      expect(await readFile(destino, "utf8")).toBe(original);
    });

    it("não modifica arquivos vizinhos ao destino", async () => {
      const vizinho = join(diretorio, "outro-arquivo.json");

      await writeFile(vizinho, "arquivo vizinho", "utf8");

      await exportar(criarRelatorio(), destino);

      expect(await readFile(vizinho, "utf8")).toBe("arquivo vizinho");

      expect(await readdir(diretorio)).toHaveLength(2);
    });
  });

  // ==================================================
  // GRUPO 5 - PERMISSÕES
  // ==================================================

  describe("Permissões do arquivo exportado", () => {
    it.skipIf(process.platform === "win32")(
      "não concede permissões de grupo ou outros em Unix",
      async () => {
        await exportar(criarRelatorio(), destino);

        const informacoes = await stat(destino);

        expect(informacoes.mode & 0o077).toBe(0);
      },
    );
  });
});
