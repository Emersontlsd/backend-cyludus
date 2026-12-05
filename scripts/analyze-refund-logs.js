import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve, extname } from "node:path";

import {
  analisarArquivoLogsReconciliacao,
  analisarLogsComManifestoReconciliacao,
} from "../src/modules/monitoring/refund-reconciliation.logs.js";

import { gerarRelatorioArquivoReconciliacao } from "../src/modules/monitoring/refund-reconciliation.report.js";

import { exportarRelatorioOperacionalReconciliacao } from "../src/modules/monitoring/refund-reconciliation.export.js";

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function textoValido(valor) {
  return typeof valor === "string" && valor.trim().length > 0;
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

  return Number.isFinite(data.getTime()) && data.toISOString() === valor;
}

function caminhoExportacaoValido(caminho) {
  return (
    textoValido(caminho) &&
    !caminho.includes("\0") &&
    extname(caminho).toLowerCase() === ".json"
  );
}

async function analisarArquivoComManifesto(caminho, caminhoManifesto) {
  const [conteudo, textoManifesto] = await Promise.all([
    readFile(caminho, "utf8"),
    readFile(caminhoManifesto, "utf8"),
  ]);

  const manifesto = JSON.parse(textoManifesto);

  return analisarLogsComManifestoReconciliacao(conteudo, manifesto);
}

async function analisarArquivoOperacional(
  caminho,
  caminhoManifesto,
  { referencia } = {},
) {
  const textoManifesto = await readFile(caminhoManifesto, "utf8");

  const manifesto = JSON.parse(textoManifesto);

  return gerarRelatorioArquivoReconciliacao(caminho, manifesto, { referencia });
}

function validarArgumentosAnalise({
  caminho,
  caminhoManifesto,
  operacional = false,
  referencia,
  caminhoSaida,
}) {
  if (!textoValido(caminho)) {
    throw new TypeError("Informe o caminho do arquivo de logs JSONL.");
  }

  if (caminhoManifesto !== undefined && !textoValido(caminhoManifesto)) {
    throw new TypeError("Informe um caminho válido para o manifesto.");
  }

  if (typeof operacional !== "boolean") {
    throw new TypeError("O modo operacional deve ser booleano.");
  }

  if (operacional) {
    if (!textoValido(caminhoManifesto)) {
      throw new TypeError("O modo operacional exige um manifesto.");
    }

    if (!referenciaValida(referencia)) {
      throw new TypeError("Informe um timestamp UTC de referência válido.");
    }
  } else if (referencia !== undefined) {
    throw new TypeError("A referência exige o modo operacional.");
  }

  if (caminhoSaida !== undefined) {
    if (!operacional) {
      throw new TypeError("A exportação exige o modo operacional.");
    }

    if (!caminhoExportacaoValido(caminhoSaida)) {
      throw new TypeError(
        "Informe um caminho válido de exportação com extensão .json.",
      );
    }
  }
}

export function interpretarArgumentosAnaliseLogs(argumentos) {
  if (!Array.isArray(argumentos)) {
    throw new TypeError("Os argumentos devem ser fornecidos em um array.");
  }

  const posicionais = [];

  let operacional = false;

  let referencia;

  let referenciaInformada = false;

  let caminhoSaida;

  let saidaInformada = false;

  for (let indice = 0; indice < argumentos.length; indice++) {
    const argumento = argumentos[indice];

    if (!textoValido(argumento)) {
      throw new TypeError("Foi encontrado um argumento inválido.");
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

      if (!textoValido(valor) || valor.startsWith("-")) {
        throw new TypeError("Informe um valor para --reference.");
      }

      referencia = valor;

      indice++;

      continue;
    }

    if (argumento === "--output") {
      if (saidaInformada) {
        throw new TypeError("A opção --output foi informada mais de uma vez.");
      }

      saidaInformada = true;

      const valor = argumentos[indice + 1];

      if (!textoValido(valor) || valor.startsWith("-")) {
        throw new TypeError("Informe um valor para --output.");
      }

      caminhoSaida = valor;

      indice++;

      continue;
    }

    if (argumento.startsWith("-")) {
      throw new TypeError(`Opção desconhecida: ${argumento}.`);
    }

    posicionais.push(argumento);

    if (posicionais.length > 2) {
      throw new TypeError("Quantidade excessiva de argumentos posicionais.");
    }
  }

  const [caminho, caminhoManifesto] = posicionais;

  const resultado = {
    caminho,
    caminhoManifesto,
    operacional,
    referencia,
  };

  if (saidaInformada) {
    resultado.caminhoSaida = caminhoSaida;
  }

  validarArgumentosAnalise(resultado);

  return resultado;
}

export async function executarAnaliseLogs({
  caminho,
  caminhoManifesto,
  operacional = false,
  referencia,
  caminhoSaida,

  analisar = analisarArquivoLogsReconciliacao,

  analisarComManifesto = analisarArquivoComManifesto,

  analisarOperacional = analisarArquivoOperacional,

  exportar = exportarRelatorioOperacionalReconciliacao,

  registrarInfo = console.log,

  registrarErro = console.error,
} = {}) {
  try {
    validarArgumentosAnalise({
      caminho,
      caminhoManifesto,
      operacional,
      referencia,
      caminhoSaida,
    });
  } catch (erro) {
    registrarErro(erro.message);

    return 2;
  }

  try {
    if (operacional) {
      const relatorio = await analisarOperacional(caminho, caminhoManifesto, {
        referencia,
      });

      const conteudo = JSON.stringify(relatorio, null, 2);

      if (caminhoSaida !== undefined) {
        try {
          await exportar(relatorio, caminhoSaida);
        } catch (erro) {
          registrarErro(`Falha ao exportar relatório: ${erro.message}`);

          return 2;
        }
      }

      registrarInfo(conteudo);

      return relatorio.aprovado ? 0 : 1;
    }

    const resultado =
      caminhoManifesto === undefined
        ? await analisar(caminho)
        : await analisarComManifesto(caminho, caminhoManifesto);

    const relatorio = {
      event: "REFUND_RECONCILIATION_LOG_ANALYSIS",

      timestamp: new Date().toISOString(),

      ...resultado,
    };

    registrarInfo(JSON.stringify(relatorio, null, 2));

    if (resultado.linhasInvalidas > 0) {
      return 1;
    }

    if (caminhoManifesto !== undefined) {
      return resultado.aprovado ? 0 : 1;
    }

    return resultado.integro ? 0 : 1;
  } catch (erro) {
    registrarErro(`Falha ao analisar logs: ${erro.message}`);

    return 2;
  }
}

const executadoDiretamente =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (executadoDiretamente) {
  try {
    const argumentos = interpretarArgumentosAnaliseLogs(process.argv.slice(2));

    process.exitCode = await executarAnaliseLogs(argumentos);
  } catch (erro) {
    console.error(erro.message);

    process.exitCode = 2;
  }
}
