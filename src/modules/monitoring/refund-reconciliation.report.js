import {
  analisarLogsComAgendamentoReconciliacao,
  analisarArquivoLogsComAgendamentoReconciliacao,
} from "./refund-reconciliation.logs.js";

const SCHEMA_VERSION = 1;

const EVENTO_RELATORIO = "REFUND_RECONCILIATION_OPERATIONAL_REPORT";

const ESTADOS_OPERACIONAIS = Object.freeze([
  "SCHEDULED",
  "PENDING",
  "ON_TIME",
  "LATE",
  "OVERDUE",
  "BEFORE_SCHEDULE",
  "INVALID_TIMESTAMP",
  "DUPLICATE_EVENT",
]);

const ESTADOS_PROBLEMATICOS = Object.freeze([
  "LATE",
  "OVERDUE",
  "BEFORE_SCHEDULE",
  "INVALID_TIMESTAMP",
  "DUPLICATE_EVENT",
]);

const ESTADOS_COM_EVIDENCIA_TERMINAL = Object.freeze([
  "ON_TIME",
  "LATE",
  "BEFORE_SCHEDULE",
  "INVALID_TIMESTAMP",
  "DUPLICATE_EVENT",
]);

const ORIGENS_DIAGNOSTICOS = Object.freeze([
  "INTEGRITY",
  "TEMPORAL",
  "COMPLETENESS",
  "OPERATIONAL",
]);

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function objetoValido(valor) {
  return valor !== null && typeof valor === "object" && !Array.isArray(valor);
}

function contadorValido(valor) {
  return Number.isSafeInteger(valor) && valor >= 0;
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

  return Number.isFinite(data.getTime()) && data.toISOString() === valor;
}

function validarContador(valor, campo) {
  if (!contadorValido(valor)) {
    throw new TypeError(`Contador inválido no relatório: ${campo}.`);
  }
}

function validarAnaliseOperacional(analise) {
  if (!objetoValido(analise)) {
    throw new TypeError("Informe um resultado de análise operacional válido.");
  }

  if (typeof analise.aprovado !== "boolean") {
    throw new TypeError("O campo aprovado deve ser booleano.");
  }

  validarContador(analise.linhasIgnoradas, "linhasIgnoradas");

  validarContador(analise.linhasInvalidas, "linhasInvalidas");

  const operacional = analise.operacional;

  if (!objetoValido(operacional)) {
    throw new TypeError("O resultado operacional deve ser um objeto.");
  }

  if (typeof operacional.aprovado !== "boolean") {
    throw new TypeError("O campo operacional.aprovado deve ser booleano.");
  }

  if (!timestampValido(operacional.referencia)) {
    throw new TypeError(
      "A referência operacional deve ser um timestamp UTC válido.",
    );
  }

  const camposContadores = [
    "totalEsperadas",
    "totalRegistrosRecebidos",
    "totalRegistrosObservados",
    "totalRegistrosFuturos",
    "totalProblemas",
  ];

  for (const campo of camposContadores) {
    validarContador(operacional[campo], `operacional.${campo}`);
  }

  if (!objetoValido(operacional.indicadores)) {
    throw new TypeError("Os indicadores operacionais devem ser um objeto.");
  }

  let totalClassificadas = 0;

  for (const estado of ESTADOS_OPERACIONAIS) {
    const quantidade = operacional.indicadores[estado];

    validarContador(quantidade, `operacional.indicadores.${estado}`);

    totalClassificadas += quantidade;
  }

  if (totalClassificadas !== operacional.totalEsperadas) {
    throw new TypeError(
      "A soma dos indicadores não corresponde ao total de execuções esperadas.",
    );
  }

  if (
    operacional.totalRegistrosObservados + operacional.totalRegistrosFuturos !==
    operacional.totalRegistrosRecebidos
  ) {
    throw new TypeError(
      "Os contadores de registros operacionais são inconsistentes.",
    );
  }

  if (!Array.isArray(operacional.resultados)) {
    throw new TypeError("Os resultados operacionais devem ser um array.");
  }

  if (operacional.resultados.length !== operacional.totalEsperadas) {
    throw new TypeError(
      "A quantidade de resultados não corresponde ao total de execuções esperadas.",
    );
  }

  const contagemResultados = Object.fromEntries(
    ESTADOS_OPERACIONAIS.map((estado) => [estado, 0]),
  );

  for (const resultado of operacional.resultados) {
    if (
      !objetoValido(resultado) ||
      !ESTADOS_OPERACIONAIS.includes(resultado.status)
    ) {
      throw new TypeError("Foi encontrado um resultado operacional inválido.");
    }

    contagemResultados[resultado.status]++;
  }

  for (const estado of ESTADOS_OPERACIONAIS) {
    if (contagemResultados[estado] !== operacional.indicadores[estado]) {
      throw new TypeError(
        `Indicador incompatível com os resultados: ${estado}.`,
      );
    }
  }

  if (!Array.isArray(operacional.problemas)) {
    throw new TypeError("Os problemas operacionais devem ser um array.");
  }

  if (operacional.problemas.length !== operacional.totalProblemas) {
    throw new TypeError("A quantidade de diagnósticos é inconsistente.");
  }

  for (const problema of operacional.problemas) {
    if (!objetoValido(problema)) {
      throw new TypeError("Foi encontrado um diagnóstico inválido.");
    }

    if (!ORIGENS_DIAGNOSTICOS.includes(problema.origem)) {
      throw new TypeError("Foi encontrada uma origem de diagnóstico inválida.");
    }

    if (typeof problema.tipo !== "string" || !problema.tipo.trim()) {
      throw new TypeError("Foi encontrado um tipo de diagnóstico inválido.");
    }
  }

  const subRelatorios = ["integridade", "completude", "temporal", "prazos"];

  for (const campo of subRelatorios) {
    if (!objetoValido(operacional[campo])) {
      throw new TypeError(`Sub-relatório operacional inválido: ${campo}.`);
    }
  }

  const aprovacaoEsperada =
    operacional.aprovado && analise.linhasInvalidas === 0;

  if (analise.aprovado !== aprovacaoEsperada) {
    throw new TypeError("O resultado de aprovação da análise é inconsistente.");
  }

  return operacional;
}

function somarEstados(indicadores, estados) {
  return estados.reduce((total, estado) => total + indicadores[estado], 0);
}

function calcularPercentual(numerador, denominador) {
  if (denominador === 0) {
    return null;
  }

  return Number(((numerador / denominador) * 100).toFixed(2));
}

function gerarResumo(analise, operacional) {
  const indicadores = operacional.indicadores;

  return {
    totalPlanejadas: operacional.totalEsperadas,

    totalAgendadas: indicadores.SCHEDULED,

    totalPendentes: indicadores.PENDING,

    totalPontuais: indicadores.ON_TIME,

    totalAtrasadas: indicadores.LATE,

    totalVencidas: indicadores.OVERDUE,

    totalAntecipadas: indicadores.BEFORE_SCHEDULE,

    totalTimestampsInvalidos: indicadores.INVALID_TIMESTAMP,

    totalDuplicadas: indicadores.DUPLICATE_EVENT,

    totalComEvidenciaTerminal: somarEstados(
      indicadores,
      ESTADOS_COM_EVIDENCIA_TERMINAL,
    ),

    totalExecucoesProblematicas: somarEstados(
      indicadores,
      ESTADOS_PROBLEMATICOS,
    ),

    totalDiagnosticos: operacional.totalProblemas,

    totalRegistrosRecebidos: operacional.totalRegistrosRecebidos,

    totalRegistrosObservados: operacional.totalRegistrosObservados,

    totalRegistrosFuturos: operacional.totalRegistrosFuturos,

    linhasIgnoradas: analise.linhasIgnoradas,

    linhasInvalidas: analise.linhasInvalidas,
  };
}

function gerarIndicadores(resumo) {
  return {
    taxaPontualidade: calcularPercentual(
      resumo.totalPontuais,
      resumo.totalPontuais + resumo.totalAtrasadas,
    ),

    taxaEvidenciaTerminal: calcularPercentual(
      resumo.totalComEvidenciaTerminal,
      resumo.totalPlanejadas,
    ),

    taxaExecucoesProblematicas: calcularPercentual(
      resumo.totalExecucoesProblematicas,
      resumo.totalPlanejadas,
    ),

    taxaVencimento: calcularPercentual(
      resumo.totalVencidas,
      resumo.totalPlanejadas,
    ),
  };
}

function gerarDiagnosticos(analise, operacional) {
  const porOrigem = Object.fromEntries(
    ORIGENS_DIAGNOSTICOS.map((origem) => [origem, 0]),
  );

  const contagemPorTipo = new Map();

  for (const problema of operacional.problemas) {
    porOrigem[problema.origem]++;

    const quantidade = contagemPorTipo.get(problema.tipo) ?? 0;

    contagemPorTipo.set(problema.tipo, quantidade + 1);
  }

  const porTipo = Object.fromEntries(
    [...contagemPorTipo.entries()].sort(([tipoA], [tipoB]) => {
      if (tipoA < tipoB) return -1;
      if (tipoA > tipoB) return 1;
      return 0;
    }),
  );

  return {
    total: operacional.totalProblemas,

    porOrigem,

    porTipo,

    linhasInvalidas: analise.linhasInvalidas,
  };
}

export function gerarRelatorioOperacionalReconciliacao(analise) {
  const operacional = validarAnaliseOperacional(analise);

  const resumo = gerarResumo(analise, operacional);

  const indicadores = gerarIndicadores(resumo);

  const diagnosticos = gerarDiagnosticos(analise, operacional);

  return {
    schemaVersion: SCHEMA_VERSION,

    event: EVENTO_RELATORIO,

    referencia: operacional.referencia,

    aprovado: analise.aprovado,

    resumo,

    indicadores,

    diagnosticos,

    analise: structuredClone(analise),
  };
}

export function gerarRelatorioLogsReconciliacao(
  conteudo,
  manifesto,
  { referencia } = {},
) {
  const analise = analisarLogsComAgendamentoReconciliacao(conteudo, manifesto, {
    referencia,
  });

  return gerarRelatorioOperacionalReconciliacao(analise);
}

export async function gerarRelatorioArquivoReconciliacao(
  caminho,
  manifesto,
  { referencia } = {},
) {
  const analise = await analisarArquivoLogsComAgendamentoReconciliacao(
    caminho,
    manifesto,
    { referencia },
  );

  return gerarRelatorioOperacionalReconciliacao(analise);
}
