import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
} from "vitest";

describe("Ponto de entrada da reconciliação", () => {
  const EXECUTION_ID =
    "550e8400-e29b-41d4-a716-446655440010";

  let codigoSaidaOriginal;
  let iniciarReconciliacao;
  let importarExecutor;
  let registrarErro;

  beforeEach(() => {
    vi.resetModules();

    codigoSaidaOriginal = process.exitCode;

    process.exitCode = 0;

    vi.stubEnv(
      "ENABLE_REFUND_RECONCILIATION",
      "false",
    );

    vi.stubEnv(
      "REFUND_RECONCILIATION_EXECUTION_ID",
      undefined,
    );

    registrarErro = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    iniciarReconciliacao = vi
      .fn()
      .mockResolvedValue(0);

    importarExecutor = vi.fn(() => ({
      iniciarReconciliacao,
    }));

    vi.doMock("dotenv/config", () => ({}));

    vi.doMock(
      "../scripts/reconcile-refunds.js",
      importarExecutor,
    );
  });

  afterEach(() => {
    process.exitCode = codigoSaidaOriginal;

    vi.unstubAllEnvs();
    vi.restoreAllMocks();

    vi.doUnmock("dotenv/config");

    vi.doUnmock(
      "../scripts/reconcile-refunds.js",
    );

    vi.resetModules();
  });

  it.each([
    undefined,
    EXECUTION_ID,
    "identificador-invalido",
    "",
  ])(
    "bloqueia antes de importar o executor quando desativado: %j",
    async (executionId) => {
      vi.stubEnv(
        "REFUND_RECONCILIATION_EXECUTION_ID",
        executionId,
      );

      await import(
        "../scripts/run-reconcile-refunds.js"
      );

      expect(importarExecutor)
        .not.toHaveBeenCalled();

      expect(iniciarReconciliacao)
        .not.toHaveBeenCalled();

      expect(process.exitCode).toBe(1);

      expect(registrarErro)
        .toHaveBeenCalledOnce();

      expect(registrarErro)
        .toHaveBeenCalledWith(
          expect.stringContaining(
            "Reconciliação desativada",
          ),
        );
    },
  );

  it("preserva a execução convencional autorizada", async () => {
    vi.stubEnv(
      "ENABLE_REFUND_RECONCILIATION",
      "true",
    );

    await import(
      "../scripts/run-reconcile-refunds.js"
    );

    expect(importarExecutor)
      .toHaveBeenCalledOnce();

    expect(iniciarReconciliacao)
      .toHaveBeenCalledOnce();

    expect(iniciarReconciliacao)
      .toHaveBeenCalledWith();

    expect(process.exitCode).toBe(0);

    expect(registrarErro)
      .not.toHaveBeenCalled();
  });

  it("encaminha o UUID fornecido pelo ambiente", async () => {
    vi.stubEnv(
      "ENABLE_REFUND_RECONCILIATION",
      "true",
    );

    vi.stubEnv(
      "REFUND_RECONCILIATION_EXECUTION_ID",
      EXECUTION_ID,
    );

    await import(
      "../scripts/run-reconcile-refunds.js"
    );

    expect(importarExecutor)
      .toHaveBeenCalledOnce();

    expect(iniciarReconciliacao)
      .toHaveBeenCalledOnce();

    expect(iniciarReconciliacao)
      .toHaveBeenCalledWith({
        executionId: EXECUTION_ID,
      });

    expect(process.exitCode).toBe(0);

    expect(registrarErro)
      .not.toHaveBeenCalled();
  });

  it("normaliza o UUID fornecido em maiúsculas", async () => {
    vi.stubEnv(
      "ENABLE_REFUND_RECONCILIATION",
      "true",
    );

    vi.stubEnv(
      "REFUND_RECONCILIATION_EXECUTION_ID",
      EXECUTION_ID.toUpperCase(),
    );

    await import(
      "../scripts/run-reconcile-refunds.js"
    );

    expect(importarExecutor)
      .toHaveBeenCalledOnce();

    expect(iniciarReconciliacao)
      .toHaveBeenCalledWith({
        executionId: EXECUTION_ID,
      });

    expect(process.exitCode).toBe(0);
  });

  it.each([
    "",
    " ",
    "null",
    "undefined",
    "identificador-invalido",
    "550e8400-e29b-11d4-a716-446655440010",
    "550e8400-e29b-71d4-a716-446655440010",
    ` ${EXECUTION_ID}`,
    `${EXECUTION_ID}\n`,
  ])(
    "rejeita UUID inválido antes de importar o executor: %j",
    async (executionId) => {
      vi.stubEnv(
        "ENABLE_REFUND_RECONCILIATION",
        "true",
      );

      vi.stubEnv(
        "REFUND_RECONCILIATION_EXECUTION_ID",
        executionId,
      );

      await import(
        "../scripts/run-reconcile-refunds.js"
      );

      expect(importarExecutor)
        .not.toHaveBeenCalled();

      expect(iniciarReconciliacao)
        .not.toHaveBeenCalled();

      expect(process.exitCode).toBe(1);

      expect(registrarErro)
        .toHaveBeenCalledOnce();

      expect(registrarErro)
        .toHaveBeenCalledWith(
          expect.stringContaining(
            "Identificador de execução inválido",
          ),
        );
    },
  );

  it.each([
    undefined,
    EXECUTION_ID,
  ])(
    "propaga código de falha do executor: %j",
    async (executionId) => {
      vi.stubEnv(
        "ENABLE_REFUND_RECONCILIATION",
        "true",
      );

      vi.stubEnv(
        "REFUND_RECONCILIATION_EXECUTION_ID",
        executionId,
      );

      iniciarReconciliacao
        .mockResolvedValue(1);

      await import(
        "../scripts/run-reconcile-refunds.js"
      );

      expect(importarExecutor)
        .toHaveBeenCalledOnce();

      expect(iniciarReconciliacao)
        .toHaveBeenCalledOnce();

      expect(process.exitCode).toBe(1);
    },
  );
});