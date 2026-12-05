
import { open, unlink } from "node:fs/promises";
import { resolve, extname } from "node:path";

const SCHEMA_VERSION = 1;

const EVENTO_RELATORIO =
  "REFUND_RECONCILIATION_OPERATIONAL_REPORT";

const ISO_UTC =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const CAMPOS_OBJETO = Object.freeze([
  "resumo",
  "indicadores",
  "diagnosticos",
  "analise",
]);

function objetoValido(valor) {
  return (
    valor !== null &&
    typeof valor === "object" &&
    !Array.isArray(valor)
  );
}

function timestampValido(valor) {
  if (
    typeof valor !== "string" ||
    valor.length !== 24 ||
    !ISO_UTC.test(valor)
  ) {
    return false;
  }

  const data = new Date(valor);

  return (
    Number.isFinite(data.getTime()) &&
    data.toISOString() === valor
  );
}

function validarRelatorio(relatorio) {
  if (!objetoValido(relatorio)) {
    throw new TypeError(
      "Informe um relatório operacional válido.",
    );
  }

  if (relatorio.schemaVersion !== SCHEMA_VERSION) {
    throw new TypeError(
      "Versão do relatório operacional incompatível.",
    );
  }

  if (relatorio.event !== EVENTO_RELATORIO) {
    throw new TypeError(
      "Evento do relatório operacional inválido.",
    );
  }

  if (!timestampValido(relatorio.referencia)) {
    throw new TypeError(
      "Referência temporal do relatório inválida.",
    );
  }

  if (typeof relatorio.aprovado !== "boolean") {
    throw new TypeError(
      "O campo aprovado deve ser booleano.",
    );
  }

  for (const campo of CAMPOS_OBJETO) {
    if (!objetoValido(relatorio[campo])) {
      throw new TypeError(
        `Campo inválido no relatório: ${campo}.`,
      );
    }
  }
}

function validarCaminho(caminho) {
  if (
    typeof caminho !== "string" ||
    !caminho.trim()
  ) {
    throw new TypeError(
      "Informe um caminho válido para exportação.",
    );
  }

  if (caminho.includes("\0")) {
    throw new TypeError(
      "O caminho de exportação contém caracteres inválidos.",
    );
  }

  if (extname(caminho).toLowerCase() !== ".json") {
    throw new TypeError(
      "O arquivo de exportação deve possuir extensão .json.",
    );
  }

  return resolve(caminho);
}

function serializarRelatorio(relatorio) {
  const conteudo = JSON.stringify(
    relatorio,
    (chave, valor) => {
      if (
        valor === undefined ||
        typeof valor === "function" ||
        typeof valor === "symbol" ||
        typeof valor === "bigint" ||
        (
          typeof valor === "number" &&
          !Number.isFinite(valor)
        )
      ) {
        throw new TypeError(
          `Valor incompatível com JSON no campo: ${chave}.`,
        );
      }

      return valor;
    },
    2,
  );

  validarRelatorio(JSON.parse(conteudo));

  return conteudo + "\n";
}

export async function exportarRelatorioOperacionalReconciliacao(
  relatorio,
  caminho,
) {
  validarRelatorio(relatorio);

  const caminhoAbsoluto =
    validarCaminho(caminho);

  const conteudo =
    serializarRelatorio(relatorio);

  const bytesEscritos =
    Buffer.byteLength(conteudo, "utf8");

  let arquivo;

  try {
    arquivo = await open(
      caminhoAbsoluto,
      "wx",
      0o600,
    );
  } catch (erro) {
    if (erro.code === "EEXIST") {
      throw new Error(
        "O arquivo de exportação já existe.",
        { cause: erro },
      );
    }

    throw erro;
  }

  try {
    await arquivo.writeFile(
      conteudo,
      { encoding: "utf8" },
    );

    await arquivo.close();
  } catch (erro) {
    const erros = [erro];

    try {
      await arquivo.close();
    } catch (erroFechamento) {
      erros.push(erroFechamento);
    }

    try {
      await unlink(caminhoAbsoluto);
    } catch (erroRemocao) {
      erros.push(erroRemocao);
    }

    if (erros.length > 1) {
      throw new AggregateError(
        erros,
        "Falha na exportação ou na limpeza do arquivo.",
      );
    }

    throw erro;
  }

  return {
    caminho: caminhoAbsoluto,
    bytesEscritos,
  };
}
