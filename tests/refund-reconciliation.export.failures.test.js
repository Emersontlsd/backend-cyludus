import { describe, expect, it, beforeEach, vi } from "vitest";

import { resolve } from "node:path";

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  unlink: vi.fn(),
  writeFile: vi.fn(),
  close: vi.fn(),
}));

vi.mock("node:fs/promises", () => ({
  open: mocks.open,
  unlink: mocks.unlink,
}));

import { exportarRelatorioOperacionalReconciliacao as exportar } from "../src/modules/monitoring/refund-reconciliation.export.js";

const DESTINO = resolve(
  "reports",
  "refund-reconciliation",
  "relatorio-teste.json",
);

function criarRelatorio() {
  return {
    schemaVersion: 1,

    event: "REFUND_RECONCILIATION_OPERATIONAL_REPORT",

    referencia: "2026-11-26T20:45:00.000Z",

    aprovado: true,

    resumo: {},

    indicadores: {},

    diagnosticos: {},

    analise: {},
  };
}

function criarErro(codigo) {
  return Object.assign(new Error(`Falha simulada: ${codigo}`), {
    code: codigo,
  });
}

describe("Falhas simuladas da exportação operacional", () => {
  let relatorio;

  beforeEach(() => {
    vi.resetAllMocks();

    relatorio = criarRelatorio();

    mocks.open.mockResolvedValue({
      writeFile: mocks.writeFile,
      close: mocks.close,
    });

    mocks.writeFile.mockResolvedValue(undefined);

    mocks.close.mockResolvedValue(undefined);

    mocks.unlink.mockResolvedValue(undefined);
  });

  // ==================================================
  // GRUPO 1 - CONTRATO COM O SISTEMA DE ARQUIVOS
  // ==================================================

  describe("Contrato com o sistema de arquivos", () => {
    it("abre o arquivo em modo exclusivo", async () => {
      await exportar(relatorio, DESTINO);

      expect(mocks.open).toHaveBeenCalledExactlyOnceWith(DESTINO, "wx", 0o600);
    });

    it("escreve o conteúdo esperado em UTF-8", async () => {
      await exportar(relatorio, DESTINO);

      expect(mocks.writeFile).toHaveBeenCalledExactlyOnceWith(
        JSON.stringify(relatorio, null, 2) + "\n",
        { encoding: "utf8" },
      );
    });

    it("fecha o arquivo após a escrita", async () => {
      await exportar(relatorio, DESTINO);

      expect(mocks.close).toHaveBeenCalledTimes(1);
    });

    it("não remove o arquivo após sucesso", async () => {
      await exportar(relatorio, DESTINO);

      expect(mocks.unlink).not.toHaveBeenCalled();
    });

    it("respeita a ordem de abertura, escrita e fechamento", async () => {
      await exportar(relatorio, DESTINO);

      const abertura = mocks.open.mock.invocationCallOrder[0];

      const escrita = mocks.writeFile.mock.invocationCallOrder[0];

      const fechamento = mocks.close.mock.invocationCallOrder[0];

      expect(abertura).toBeLessThan(escrita);

      expect(escrita).toBeLessThan(fechamento);
    });

    it("retorna os metadados somente após o fechamento", async () => {
      const resultado = await exportar(relatorio, DESTINO);

      expect(resultado).toEqual({
        caminho: DESTINO,

        bytesEscritos: Buffer.byteLength(
          JSON.stringify(relatorio, null, 2) + "\n",
          "utf8",
        ),
      });

      expect(mocks.close).toHaveBeenCalledTimes(1);
    });
  });

  // ==================================================
  // GRUPO 2 - FALHAS DE ABERTURA
  // ==================================================

  describe("Falhas de abertura", () => {
    it.each([
      "EACCES",
      "EPERM",
      "ENOENT",
      "ENOSPC",
      "EIO",
      "EMFILE",
      "ENFILE",
      "EROFS",
      "ENOTDIR",
      "EISDIR",
    ])("preserva o erro original de abertura: %s", async (codigo) => {
      const erro = criarErro(codigo);

      mocks.open.mockRejectedValueOnce(erro);

      await expect(exportar(relatorio, DESTINO)).rejects.toBe(erro);

      expect(mocks.writeFile).not.toHaveBeenCalled();

      expect(mocks.close).not.toHaveBeenCalled();

      expect(mocks.unlink).not.toHaveBeenCalled();
    });

    it("converte EEXIST em erro de destino existente", async () => {
      mocks.open.mockRejectedValueOnce(criarErro("EEXIST"));

      await expect(exportar(relatorio, DESTINO)).rejects.toThrow(/já existe/);
    });

    it("preserva a causa original de EEXIST", async () => {
      const erro = criarErro("EEXIST");

      mocks.open.mockRejectedValueOnce(erro);

      await expect(exportar(relatorio, DESTINO)).rejects.toMatchObject({
        cause: erro,
      });
    });

    it("não tenta remover arquivo preexistente", async () => {
      mocks.open.mockRejectedValueOnce(criarErro("EEXIST"));

      await expect(exportar(relatorio, DESTINO)).rejects.toThrow();

      expect(mocks.writeFile).not.toHaveBeenCalled();

      expect(mocks.close).not.toHaveBeenCalled();

      expect(mocks.unlink).not.toHaveBeenCalled();
    });
  });

  // ==================================================
  // GRUPO 3 - FALHAS DE ESCRITA
  // ==================================================

  describe("Falhas de escrita", () => {
    it.each(["ENOSPC", "EIO", "EACCES", "EPERM", "EDQUOT", "EFBIG"])(
      "fecha e remove o arquivo após falha %s",
      async (codigo) => {
        const erro = criarErro(codigo);

        mocks.writeFile.mockRejectedValueOnce(erro);

        await expect(exportar(relatorio, DESTINO)).rejects.toBe(erro);

        expect(mocks.close).toHaveBeenCalledTimes(1);

        expect(mocks.unlink).toHaveBeenCalledExactlyOnceWith(DESTINO);
      },
    );

    it("tenta fechar antes de remover o arquivo", async () => {
      mocks.writeFile.mockRejectedValueOnce(criarErro("EIO"));

      await expect(exportar(relatorio, DESTINO)).rejects.toThrow();

      expect(mocks.close.mock.invocationCallOrder[0]).toBeLessThan(
        mocks.unlink.mock.invocationCallOrder[0],
      );
    });

    it("não retorna metadados após falha de escrita", async () => {
      mocks.writeFile.mockRejectedValueOnce(criarErro("ENOSPC"));

      await expect(exportar(relatorio, DESTINO)).rejects.toMatchObject({
        code: "ENOSPC",
      });
    });

    it("preserva o relatório original após falha", async () => {
      const original = structuredClone(relatorio);

      mocks.writeFile.mockRejectedValueOnce(criarErro("EIO"));

      await expect(exportar(relatorio, DESTINO)).rejects.toThrow();

      expect(relatorio).toEqual(original);
    });
  });

  // ==================================================
  // GRUPO 4 - FALHAS DE FECHAMENTO
  // ==================================================

  describe("Falhas de fechamento", () => {
    it("tenta fechar novamente após falha inicial", async () => {
      const erro = criarErro("EIO");

      mocks.close.mockRejectedValueOnce(erro);

      await expect(exportar(relatorio, DESTINO)).rejects.toBe(erro);

      expect(mocks.close).toHaveBeenCalledTimes(2);
    });

    it("remove o arquivo após falha de fechamento", async () => {
      mocks.close.mockRejectedValueOnce(criarErro("EIO"));

      await expect(exportar(relatorio, DESTINO)).rejects.toThrow();

      expect(mocks.unlink).toHaveBeenCalledExactlyOnceWith(DESTINO);
    });

    it("não repete a escrita após falha de fechamento", async () => {
      mocks.close.mockRejectedValueOnce(criarErro("EIO"));

      await expect(exportar(relatorio, DESTINO)).rejects.toThrow();

      expect(mocks.writeFile).toHaveBeenCalledTimes(1);
    });

    it("preserva o erro inicial quando o segundo fechamento funciona", async () => {
      const erro = criarErro("EIO");

      mocks.close.mockRejectedValueOnce(erro).mockResolvedValueOnce(undefined);

      await expect(exportar(relatorio, DESTINO)).rejects.toBe(erro);
    });
  });

  // ==================================================
  // GRUPO 5 - FALHAS ACUMULADAS
  // ==================================================

  describe("Falhas acumuladas", () => {
    it("gera AggregateError quando escrita e fechamento falham", async () => {
      const escrita = criarErro("ENOSPC");

      const fechamento = criarErro("EIO");

      mocks.writeFile.mockRejectedValueOnce(escrita);

      mocks.close.mockRejectedValueOnce(fechamento);

      const resultado = exportar(relatorio, DESTINO);

      await expect(resultado).rejects.toBeInstanceOf(AggregateError);

      await expect(resultado).rejects.toMatchObject({
        errors: [escrita, fechamento],
      });

      expect(mocks.unlink).toHaveBeenCalledTimes(1);
    });

    it("gera AggregateError quando escrita e remoção falham", async () => {
      const escrita = criarErro("EIO");

      const remocao = criarErro("EACCES");

      mocks.writeFile.mockRejectedValueOnce(escrita);

      mocks.unlink.mockRejectedValueOnce(remocao);

      const resultado = exportar(relatorio, DESTINO);

      await expect(resultado).rejects.toBeInstanceOf(AggregateError);

      await expect(resultado).rejects.toMatchObject({
        errors: [escrita, remocao],
      });
    });

    it("preserva os três erros quando toda a limpeza falha", async () => {
      const escrita = criarErro("ENOSPC");

      const fechamento = criarErro("EIO");

      const remocao = criarErro("EPERM");

      mocks.writeFile.mockRejectedValueOnce(escrita);

      mocks.close.mockRejectedValueOnce(fechamento);

      mocks.unlink.mockRejectedValueOnce(remocao);

      const resultado = exportar(relatorio, DESTINO);

      await expect(resultado).rejects.toBeInstanceOf(AggregateError);

      await expect(resultado).rejects.toMatchObject({
        errors: [escrita, fechamento, remocao],
      });
    });

    it("preserva os erros de dois fechamentos consecutivos", async () => {
      const primeiro = criarErro("EIO");

      const segundo = criarErro("EBADF");

      mocks.close
        .mockRejectedValueOnce(primeiro)
        .mockRejectedValueOnce(segundo);

      await expect(exportar(relatorio, DESTINO)).rejects.toMatchObject({
        errors: [primeiro, segundo],
      });

      expect(mocks.unlink).toHaveBeenCalledTimes(1);
    });

    it("preserva falhas de fechamento e remoção", async () => {
      const fechamento = criarErro("EIO");

      const remocao = criarErro("EACCES");

      mocks.close.mockRejectedValueOnce(fechamento);

      mocks.unlink.mockRejectedValueOnce(remocao);

      await expect(exportar(relatorio, DESTINO)).rejects.toMatchObject({
        errors: [fechamento, remocao],
      });
    });

    it("preserva falhas dos dois fechamentos e da remoção", async () => {
      const primeiro = criarErro("EIO");

      const segundo = criarErro("EBADF");

      const remocao = criarErro("EPERM");

      mocks.close
        .mockRejectedValueOnce(primeiro)
        .mockRejectedValueOnce(segundo);

      mocks.unlink.mockRejectedValueOnce(remocao);

      const resultado = exportar(relatorio, DESTINO);

      await expect(resultado).rejects.toBeInstanceOf(AggregateError);

      await expect(resultado).rejects.toMatchObject({
        errors: [primeiro, segundo, remocao],
      });
    });

    it("preserva ENOENT ocorrido durante a limpeza", async () => {
      const escrita = criarErro("EIO");

      const remocao = criarErro("ENOENT");

      mocks.writeFile.mockRejectedValueOnce(escrita);

      mocks.unlink.mockRejectedValueOnce(remocao);

      await expect(exportar(relatorio, DESTINO)).rejects.toMatchObject({
        errors: [escrita, remocao],
      });
    });
  });

  // ==================================================
  // GRUPO 6 - VALIDAÇÃO ANTES DO ACESSO AO DISCO
  // ==================================================

  describe("Validação antes do acesso ao disco", () => {
    it("não abre arquivo para relatório inválido", async () => {
      await expect(exportar(null, DESTINO)).rejects.toBeInstanceOf(TypeError);

      expect(mocks.open).not.toHaveBeenCalled();
    });

    it("não abre arquivo para caminho inválido", async () => {
      await expect(exportar(relatorio, "relatorio.txt")).rejects.toBeInstanceOf(
        TypeError,
      );

      expect(mocks.open).not.toHaveBeenCalled();
    });

    it("não abre arquivo quando a serialização falha", async () => {
      relatorio.campoInvalido = 100n;

      await expect(exportar(relatorio, DESTINO)).rejects.toBeInstanceOf(
        TypeError,
      );

      expect(mocks.open).not.toHaveBeenCalled();
    });

    it("não executa limpeza após falha de validação", async () => {
      await expect(exportar(null, DESTINO)).rejects.toThrow();

      expect(mocks.writeFile).not.toHaveBeenCalled();

      expect(mocks.close).not.toHaveBeenCalled();

      expect(mocks.unlink).not.toHaveBeenCalled();
    });
  });

  // ==================================================
  // GRUPO 7 - RECUPERAÇÃO APÓS FALHAS
  // ==================================================

  describe("Recuperação após falhas", () => {
    it("permite nova tentativa após falha de abertura", async () => {
      mocks.open.mockRejectedValueOnce(criarErro("EMFILE"));

      await expect(exportar(relatorio, DESTINO)).rejects.toThrow();

      await expect(exportar(relatorio, DESTINO)).resolves.toMatchObject({
        caminho: DESTINO,
      });

      expect(mocks.open).toHaveBeenCalledTimes(2);

      expect(mocks.unlink).not.toHaveBeenCalled();
    });

    it("permite nova tentativa após falha de escrita e limpeza bem-sucedida", async () => {
      mocks.writeFile.mockRejectedValueOnce(criarErro("ENOSPC"));

      await expect(exportar(relatorio, DESTINO)).rejects.toThrow();

      await expect(exportar(relatorio, DESTINO)).resolves.toMatchObject({
        caminho: DESTINO,
      });

      expect(mocks.writeFile).toHaveBeenCalledTimes(2);

      expect(mocks.unlink).toHaveBeenCalledTimes(1);
    });

    it("permite nova tentativa após falha de fechamento e limpeza bem-sucedida", async () => {
      mocks.close.mockRejectedValueOnce(criarErro("EIO"));

      await expect(exportar(relatorio, DESTINO)).rejects.toThrow();

      await expect(exportar(relatorio, DESTINO)).resolves.toMatchObject({
        caminho: DESTINO,
      });

      expect(mocks.close).toHaveBeenCalledTimes(3);

      expect(mocks.unlink).toHaveBeenCalledTimes(1);
    });

    it("permite exportação válida após falha de serialização", async () => {
      await expect(
        exportar(
          {
            ...relatorio,
            campoInvalido: undefined,
          },
          DESTINO,
        ),
      ).rejects.toThrow();

      await expect(exportar(relatorio, DESTINO)).resolves.toMatchObject({
        caminho: DESTINO,
      });

      expect(mocks.open).toHaveBeenCalledTimes(1);
    });
  });
});
