
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

import {
  analisarArquivoLogsReconciliacao,
  analisarLogsComManifestoReconciliacao,
} from "../src/modules/monitoring/refund-reconciliation.logs.js";

import {
  gerarRelatorioArquivoReconciliacao,
} from "../src/modules/monitoring/refund-reconciliation.report.js";

const ISO_UTC =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function textoValido(valor) {
  return (
    typeof valor === "string" &&
    valor.trim().length > 0
  );
}

function referenciaValida(valor) {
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

async function analisarArquivoComManifesto(
  caminho,
  caminhoManifesto,
) {
  const [conteudo, textoManifesto] =
    await Promise.all([
      readFile(caminho, "utf8"),
      readFile(caminhoManifesto, "utf8"),
    ]);

  const manifesto =
    JSON.parse(textoManifesto);

  return analisarLogsComManifestoReconciliacao(
    conteudo,
    manifesto,
  );
}

async function analisarArquivoOperacional(
  caminho,
  caminhoManifesto,
  { referencia } = {},
) {
  const textoManifesto =
    await readFile(
      caminhoManifesto,
      "utf8",
    );

  const manifesto =
    JSON.parse(textoManifesto);

  return gerarRelatorioArquivoReconciliacao(
    caminho,
    manifesto,
    { referencia },
  );
}

function validarArgumentosAnalise({
  caminho,
  caminhoManifesto,
  operacional = false,
  referencia,
}) {
  if (!textoValido(caminho)) {
    throw new TypeError(
      "Informe o caminho do arquivo de logs JSONL.",
    );
  }

  if (
    caminhoManifesto !== undefined &&
    !textoValido(caminhoManifesto)
  ) {
    throw new TypeError(
      "Informe um caminho válido para o manifesto.",
    );
  }

  if (typeof operacional !== "boolean") {
    throw new TypeError(
      "O modo operacional deve ser booleano.",
    );
  }

  if (operacional) {
    if (!textoValido(caminhoManifesto)) {
      throw new TypeError(
        "O modo operacional exige um manifesto.",
      );
    }

    if (!referenciaValida(referencia)) {
      throw new TypeError(
        "Informe um timestamp UTC de referência válido.",
      );
    }
  } else if (referencia !== undefined) {
    throw new TypeError(
      "A referência exige o modo operacional.",
    );
  }
}

export function interpretarArgumentosAnaliseLogs(
  argumentos,
) {
  if (!Array.isArray(argumentos)) {
    throw new TypeError(
      "Os argumentos devem ser fornecidos em um array.",
    );
  }

  const posicionais = [];

  let operacional = false;

  let referencia;

  let referenciaInformada = false;

  for (
    let indice = 0;
    indice < argumentos.length;
    indice++
  ) {
    const argumento = argumentos[indice];

    if (!textoValido(argumento)) {
      throw new TypeError(
        "Foi encontrado um argumento inválido.",
      );
    }

    if (argumento === "--operational") {
      if (operacional) {
        throw new TypeError(
          "A opção --operational foi informada mais de uma vez.",
        );
      }

      operacional = true;

      continue;
    }

    if (argumento === "--reference") {
      if (referenciaInformada) {
        throw new TypeError(
          "A opção --reference foi informada mais de uma vez.",
        );
      }

      referenciaInformada = true;

      const valor = argumentos[indice + 1];

      if (
        !textoValido(valor) ||
        valor.startsWith("-")
      ) {
        throw new TypeError(
          "Informe um valor para --reference.",
        );
      }

      referencia = valor;

      indice++;

      continue;
    }

    if (argumento.startsWith("-")) {
      throw new TypeError(
        `Opção desconhecida: ${argumento}.`,
      );
    }

    posicionais.push(argumento);

    if (posicionais.length > 2) {
      throw new TypeError(
        "Quantidade excessiva de argumentos posicionais.",
      );
    }
  }

  const [
    caminho,
    caminhoManifesto,
  ] = posicionais;

  const resultado = {
    caminho,
    caminhoManifesto,
    operacional,
    referencia,
  };

  validarArgumentosAnalise(resultado);

  return resultado;
}

export async function executarAnaliseLogs({
  caminho,
  caminhoManifesto,
  operacional = false,
  referencia,

  analisar =
    analisarArquivoLogsReconciliacao,

  analisarComManifesto =
    analisarArquivoComManifesto,

  analisarOperacional =
    analisarArquivoOperacional,

  registrarInfo = console.log,

  registrarErro = console.error,
} = {}) {
  try {
    validarArgumentosAnalise({
      caminho,
      caminhoManifesto,
      operacional,
      referencia,
    });
  } catch (erro) {
    registrarErro(erro.message);

    return 2;
  }

  try {
    if (operacional) {
      const relatorio =
        await analisarOperacional(
          caminho,
          caminhoManifesto,
          { referencia },
        );

      registrarInfo(
        JSON.stringify(
          relatorio,
          null,
          2,
        ),
      );

      return relatorio.aprovado ? 0 : 1;
    }

    const resultado =
      caminhoManifesto === undefined
        ? await analisar(caminho)
        : await analisarComManifesto(
            caminho,
            caminhoManifesto,
          );

    const relatorio = {
      event:
        "REFUND_RECONCILIATION_LOG_ANALYSIS",

      timestamp:
        new Date().toISOString(),

      ...resultado,
    };

    registrarInfo(
      JSON.stringify(
        relatorio,
        null,
        2,
      ),
    );

    if (resultado.linhasInvalidas > 0) {
      return 1;
    }

    if (caminhoManifesto !== undefined) {
      return resultado.aprovado ? 0 : 1;
    }

    return resultado.integro ? 0 : 1;
  } catch (erro) {
    registrarErro(
      `Falha ao analisar logs: ${erro.message}`,
    );

    return 2;
  }
}

const executadoDiretamente =
  process.argv[1] &&
  import.meta.url ===
    pathToFileURL(
      resolve(process.argv[1]),
    ).href;

if (executadoDiretamente) {
  try {
    const argumentos =
      interpretarArgumentosAnaliseLogs(
        process.argv.slice(2),
      );

    process.exitCode =
      await executarAnaliseLogs(
        argumentos,
      );
  } catch (erro) {
    console.error(erro.message);

    process.exitCode = 2;
  }
}
