# Reconciliação de reembolsos — Cyludus

## 1. Objetivo

Verificar pagamentos aprovados no Mercado Pago e reconciliar eventuais reembolsos com os registros internos do Cyludus.

A reconciliação é uma operação financeira sensível e deve permanecer desativada até a validação operacional.

## 2. Comando disponível

```powershell
npm run reconcile:refunds
```

O comando utiliza:

- `scripts/run-reconcile-refunds.js`
- `scripts/reconcile-refunds.js`
- `src/modules/payments/payment-refund.reconciliation-batch.js`

## 3. Autorização

Variável de ambiente:

```env
ENABLE_REFUND_RECONCILIATION=false
```

A execução somente é autorizada quando o valor é exatamente `true`.

O ponto de entrada verifica essa variável antes de importar os módulos financeiros.

**Importante:** não habilitar a reconciliação em produção sem autorização operacional e validação prévia.

## 4. Seleção dos pagamentos

São considerados pagamentos com:

- `status = APPROVED`
- `provider = MERCADO_PAGO`
- `providerOrderId` preenchido
- `providerPaymentId` preenchido

O limite padrão é de **100 pagamentos por execução**.

O limite permitido é de **1 a 500 pagamentos**.

As consultas ao banco utilizam lotes de até **50 registros**.

## 5. Controle de concorrência

O processamento utiliza um bloqueio distribuído.

Se outra instância possuir o bloqueio, a execução é interrompida sem processar pagamentos.

O bloqueio é renovado durante o processamento, com:

- Heartbeat a cada 60 segundos.
- Duração solicitada do bloqueio de 300 segundos.
- Verificação da validade do bloqueio durante o processamento.

O sistema tenta liberar o bloqueio ao finalizar.

## 6. Cursor de processamento

O sistema mantém um cursor persistido para acompanhar o progresso entre execuções.

Após processar cada pagamento, o cursor é atualizado.

Quando a consulta não encontra mais registros elegíveis, o cursor é reiniciado.

O cursor permite continuar a varredura dos pagamentos entre execuções.

**Atenção:** o cursor registra o avanço da varredura, não garante que um pagamento com erro será automaticamente reprocessado na execução seguinte.

## 7. Resultado da reconciliação

O resumo contém:

| Campo            | Descrição                                       |
| ---------------- | ----------------------------------------------- |
| `verificados`    | Pagamentos analisados                           |
| `reembolsados`   | Pagamentos reconciliados                        |
| `semReembolso`   | Pagamentos sem reembolso identificado           |
| `naoConfirmados` | Reembolsos não totalmente confirmados           |
| `erros`          | Falhas individuais ou resultados inesperados    |
| `bloqueado`      | Indica quando outra instância possui o bloqueio |

O campo `bloqueado` aparece quando a execução não consegue adquirir o bloqueio.

## 8. Códigos de saída

### Código 0

- Processamento concluído sem erros contabilizados.
- Execução não realizada porque outra instância possui o bloqueio.

### Código 1

- Autorização ausente.
- Erros contabilizados no processamento.
- Falha geral de reconciliação.
- Falha ao desconectar o Prisma.

**Importante:** código `0` não significa necessariamente que algum pagamento tenha sido processado.

### Identificadores de observabilidade

O executor registra um identificador ao finalizar a execução, permitindo diferenciar os resultados nos logs.

| Identificador                          | Significado                                                | Código de saída |
| -------------------------------------- | ---------------------------------------------------------- | --------------- |
| `REFUND_RECONCILIATION_COMPLETED`      | Reconciliação concluída sem erros contabilizados           | `0`             |
| `REFUND_RECONCILIATION_SKIPPED_LOCKED` | Execução ignorada porque outra instância possui o bloqueio | `0`             |
| `REFUND_RECONCILIATION_FAILED`         | Falha no processamento ou na desconexão do Prisma          | `1`             |

Esses identificadores podem ser utilizados futuramente para monitoramento e alertas.

**Importante:** uma execução ignorada por bloqueio não deve ser interpretada como processamento concluído.

O identificador `REFUND_RECONCILIATION_FAILED` também é registrado quando a execução apresenta erros individuais, mesmo que outros pagamentos tenham sido processados com sucesso.

A ausência de um identificador final pode indicar que o processo foi interrompido antes de concluir a execução.

### Logs estruturados em JSON

Além das mensagens textuais, o executor registra um evento estruturado
ao finalizar a execução.

Exemplo:

```json
{
  "executionId": "550e8400-e29b-41d4-a716-446655440000",
  "event": "REFUND_RECONCILIATION_COMPLETED",
  "status": "SUCCESS",
  "exitCode": 0,
  "timestamp": "2026-11-16T21:30:00.000Z",
  "summary": {
    "verificados": 5,
    "reembolsados": 2,
    "semReembolso": 3,
    "naoConfirmados": 0,
    "erros": 0
  }
}
```

O timestamp acima é ilustrativo. O executor utiliza a data e hora
reais da execução, em formato ISO 8601 UTC.

Os status possíveis são:

- `SUCCESS`: processamento concluído sem erros.
- `SKIPPED`: execução ignorada por bloqueio distribuído.
- `FAILED`: processamento ou desconexão com falha.

O campo `summary` contém contadores operacionais. Quando a reconciliação
lança uma exceção antes de retornar um resumo, seu valor é `null`.

Os eventos estruturados são registrados em stdout quando o código de
saída é `0` e em stderr quando o código de saída é `1`.

A execução não autorizada é bloqueada antes do carregamento do
executor financeiro e não gera esse evento estruturado.

### Monitoramento futuro

Os eventos JSON poderão ser utilizados por ferramentas de monitoramento
para identificar falhas e execuções ignoradas por bloqueio.

O módulo está integrado ao executor de reconciliação e gera
alertas operacionais estruturados em JSON.

Os alertas são registrados localmente em stdout ou stderr,
sem envio de notificações externas.

Ainda não existem coleta automática de logs, notificações
externas ou agendamento da reconciliação.

A ausência de um evento final também deverá ser considerada
em um monitoramento futuro, pois pode indicar interrupção
inesperada do processo.

## 9. Tratamento de falhas

Falhas individuais são registradas e contabilizadas.

Falhas gerais interrompem a execução.

O sistema tenta liberar o bloqueio e desconectar o Prisma durante a finalização.

A perda do bloqueio pode interromper o processamento.

A recuperação de falhas e o reprocessamento de pagamentos devem ser validados antes de qualquer agendamento automático.

## 10. Segurança operacional

- Não compartilhar credenciais do banco ou Mercado Pago.
- Não registrar tokens ou segredos nos logs.
- Manter a autorização desativada por padrão.
- Não executar operações financeiras reais durante testes.
- Não iniciar múltiplas execuções manualmente.
- Investigar erros antes de repetir operações.
- Não considerar testes unitários suficientes para liberar o uso em produção.
- Não habilitar agendamentos sem monitoramento e procedimento de recuperação.

## 11. Testes automatizados

Os testes relevantes incluem:

- `tests/reconcile-refunds.script.test.js`
- `tests/run-reconcile-refunds.test.js`
- Testes do processamento em lote.
- Testes do cursor e bloqueio distribuído.
- Testes da reconciliação individual.

Para executar todos os testes:

```powershell
npm test
```

Os testes automatizados utilizam simulações e não substituem uma validação operacional controlada.

## 12. Agendamento futuro

Ainda não há agendamento automático configurado.

Antes de implementar um agendador, definir:

- Ambiente de execução.
- Frequência de processamento.
- Responsável operacional.
- Monitoramento e alertas.
- Política de repetição após falhas.
- Comportamento quando o bloqueio estiver ocupado.
- Procedimento de desativação emergencial.
- Validação com dados e credenciais de teste.

## 13. Monitoramento operacional dos eventos

O módulo `src/modules/monitoring/refund-reconciliation.monitor.js`
disponibiliza a função `classificarEventoReconciliacao`.

Ela recebe um objeto ou uma string JSON com o resultado da
reconciliação e retorna uma classificação operacional.

### Classificações

| Evento                               | Gravidade | Requer atenção |
| ------------------------------------ | --------- | -------------- |
| REFUND_RECONCILIATION_COMPLETED      | INFO      | Não            |
| REFUND_RECONCILIATION_SKIPPED_LOCKED | WARNING   | Sim            |
| REFUND_RECONCILIATION_FAILED         | ERROR     | Sim            |
| Evento inválido ou desconhecido      | ERROR     | Sim            |

O classificador verifica a compatibilidade entre o evento,
o status e o código de saída.

### Orientações operacionais

**INFO:** registrar a conclusão da execução.

**WARNING:** verificar se existe outra reconciliação em andamento.
O bloqueio ocupado não significa necessariamente uma falha.

**ERROR:** investigar a causa antes de considerar uma nova execução.

Eventos inválidos ou contraditórios exigem investigação e não
devem ser interpretados como sucesso.

### Limitações atuais

O módulo apenas classifica eventos recebidos.

Ainda não existem:

- Coleta automática de logs.
- Notificações externas.
- Agendamento da reconciliação.
- Detecção automática de ausência de execução.
- Integração com plataformas de monitoramento.

A reconciliação deve permanecer desativada até a conclusão das
validações operacionais necessárias.

### Testes

O classificador possui testes automatizados em:

`tests/refund-reconciliation.monitor.test.js`

Para executá-los:

```powershell
npx vitest run tests/refund-reconciliation.monitor.test.js
```

### Registros de alertas operacionais

O módulo `src/modules/monitoring/refund-reconciliation.alert.js`
disponibiliza duas funções:

- `criarAlertaReconciliacao`: transforma um evento em um alerta estruturado.
- `registrarAlertaReconciliacao`: registra o alerta em formato JSON.

Os registros possuem os campos:

- `source`: origem do alerta.
- `executionId`: identificador UUID v4 da execução, quando presente no evento de origem.
- `event`: identificador do evento.
- `severity`: INFO, WARNING ou ERROR.
- `requiresAttention`: indica necessidade de acompanhamento.
- `message`: descrição operacional.

Os registros INFO e WARNING são enviados para stdout.

Os registros ERROR são enviados para stderr.

O módulo está integrado ao executor de reconciliação e gera alertas estruturados em JSON. Os alertas são registrados localmente em stdout ou stderr, sem envio de notificações externas.

Os testes estão em:

`tests/refund-reconciliation.alert.test.js`

### Integração dos alertas ao executor

O executor `scripts/reconcile-refunds.js` utiliza o módulo
`refund-reconciliation.alert.js` para gerar alertas operacionais.

Após a finalização da reconciliação e a tentativa de desconexão
do Prisma, o executor registra:

1. O identificador textual do resultado.
2. O evento estruturado em JSON.
3. Um alerta operacional estruturado em JSON.

Cada execução do executor produz um alerta final, classificado como:

- INFO: reconciliação concluída sem erros.
- WARNING: reconciliação ignorada por bloqueio ocupado.
- ERROR: falha de reconciliação, erros individuais ou falha de desconexão.

Os alertas INFO e WARNING são registrados em stdout.
Os alertas ERROR são registrados em stderr.

A emissão do alerta é protegida por tratamento de exceções.
Uma falha no registro do alerta não altera o código de saída
da reconciliação e não provoca uma nova execução financeira.

A tentativa de execução sem autorização continua bloqueada
antes da inicialização do processamento financeiro.

A integração não realiza notificações externas e não
habilita execução automática ou agendamento.

Os testes de integração estão em:

`tests/reconcile-refunds.script.test.js`

## 14. Estado atual

| Funcionalidade                        | Situação                     |
| ------------------------------------- | ---------------------------- |
| Executor manual                       | Implementado                 |
| Proteção por variável de ambiente     | Implementada                 |
| Bloqueio distribuído                  | Implementado                 |
| Cursor persistido                     | Implementado                 |
| Testes automatizados                  | Aprovados na última execução |
| Execução financeira real              | Não validada                 |
| Agendamento automático                | Não implementado             |
| Classificação de eventos operacionais | Implementada                 |
| Coleta automática de logs             | Não implementada             |
| Alertas automáticos                   | Não implementados            |
| Geração de alertas estruturados       | Implementada                 |
| Integração dos alertas ao executor    | Implementada                 |

## 15. Recomendações para produção

Antes de liberar a reconciliação em produção:

1. Validar o fluxo em ambiente de testes.
2. Confirmar a configuração das credenciais.
3. Revisar os mecanismos de bloqueio e cursor.
4. Implementar monitoramento e alertas.
5. Definir uma política segura de recuperação de falhas.
6. Validar o comportamento diante de interrupções inesperadas.
7. Documentar os responsáveis pela operação.
8. Obter autorização para habilitar a execução.

**A reconciliação deve permanecer desativada até a conclusão dessas verificações.**

## 16. Identificador único de execução (`executionId`)

Cada chamada ao executor de reconciliação gera um UUID v4 por meio
de `randomUUID()` do Node.js.

O identificador permite correlacionar o evento estruturado com
o alerta operacional da mesma execução.

### Regras

- Cada execução recebe um identificador diferente.
- O evento e o alerta compartilham o mesmo `executionId`.
- O identificador é preservado em conclusões, bloqueios e falhas.
- Registros antigos sem `executionId` continuam compatíveis.
- A identificação não altera o processamento financeiro.
- A autorização continua controlada por `ENABLE_REFUND_RECONCILIATION`.

### Limitações

O identificador não garante persistência ou entrega dos registros.

A detecção de registros duplicados, ausentes ou inconsistentes
será tratada em uma etapa posterior.

Os alertas continuam locais, sem notificações externas.

## 17. Integridade dos registros operacionais

O módulo `src/modules/monitoring/refund-reconciliation.integrity.js` realiza uma análise independente da integridade dos registros operacionais da reconciliação de reembolsos.

A função `analisarIntegridadeReconciliacao(registros)` recebe um array de eventos e alertas, representados por objetos JavaScript ou strings JSON.

A análise é executada exclusivamente em memória, sem consultar o banco de dados, acessar o Mercado Pago ou executar operações financeiras.

### 17.1. Correlação por executionId

Os eventos finais e seus alertas são correlacionados pelo identificador `executionId`, no formato UUID v4.

A análise identifica:

- `DUPLICATE_EVENT`: mais de um evento final com o mesmo identificador.
- `DUPLICATE_ALERT`: mais de um alerta com o mesmo identificador.
- `MISSING_ALERT`: evento final sem alerta correspondente.
- `ORPHAN_ALERT`: alerta sem evento final correspondente.
- `INCONSISTENT_EVENT`: evento incompatível com as regras de classificação operacional.
- `INCONSISTENT_ALERT`: divergência entre os campos do alerta e a classificação esperada para o evento.
- `INVALID_EXECUTION_ID`: identificador presente, mas fora do formato UUID v4.
- `INVALID_RECORD`: registro inválido ou JSON que não pode ser interpretado.
- `UNKNOWN_RECORD`: registro que não corresponde à estrutura reconhecida de evento final ou alerta.

### 17.2. Compatibilidade com registros antigos

Registros anteriores à introdução do `executionId` continuam sendo aceitos como registros legados.

Eventos legados reconhecidos são submetidos à validação de consistência entre `event`, `status` e `exitCode`.

A ausência do identificador impede a correlação segura entre o evento e seu alerta, mas não representa automaticamente uma falha.

### 17.3. Resultado da análise

A função retorna um objeto com:

- `integro`: indica se foram identificados problemas nos registros analisados.
- `totalRegistros`: quantidade de entradas recebidas.
- `totalEventos`: quantidade de identificadores únicos de eventos reconhecidos e correlacionáveis.
- `totalAlertas`: quantidade de identificadores únicos de alertas reconhecidos e correlacionáveis.
- `registrosLegados`: quantidade de registros reconhecidos sem `executionId`.
- `problemas`: lista das inconsistências identificadas, com tipo, identificador e detalhes disponíveis.

O resultado `integro: true` significa apenas que nenhuma inconsistência foi identificada nos registros fornecidos. Não comprova que todos os registros produzidos pelo executor foram coletados.

### 17.4. Limitações

O módulo não realiza coleta automática de logs, agendamento, monitoramento contínuo ou envio de notificações externas.

Uma execução completamente ausente não pode ser identificada apenas pela análise dos registros recebidos. Essa verificação dependerá futuramente de uma referência externa, como um agendamento esperado ou um registro de início.

Registros legados sem `executionId` não podem ser correlacionados com segurança.

### 17.5. Testes automatizados

Os testes estão disponíveis em:

`tests/refund-reconciliation.integrity.test.js`

Eles abrangem correlação, duplicidades, inconsistências, identificadores inválidos, registros legados e entradas malformadas.

A implementação não modifica o processamento financeiro nem exige a ativação da reconciliação.

## 18. Leitura e análise operacional de logs

O backend possui um leitor independente de logs da reconciliação de reembolsos, implementado em:

`src/modules/monitoring/refund-reconciliation.logs.js`

O módulo permite analisar registros armazenados em arquivos JSON Lines (JSONL), com um objeto JSON por linha.

### 18.1. Extração dos registros

A função `extrairRegistrosReconciliacao(conteudo)` interpreta o conteúdo recebido e seleciona eventos finais e alertas operacionais da reconciliação.

A extração retorna:

- `registros`: eventos e alertas reconhecidos.
- `linhasIgnoradas`: mensagens comuns ou registros não relacionados.
- `linhasInvalidas`: linhas que aparentam conter objetos ou arrays JSON, mas não podem ser interpretadas.

A distinção entre mensagens comuns e JSON malformado é heurística. Linhas malformadas que não começam com `{` ou `[` podem ser classificadas como ignoradas.

### 18.2. Análise de integridade

A função `analisarLogsReconciliacao(conteudo)` utiliza o módulo de integridade existente para verificar duplicidades, alertas ausentes, alertas órfãos e inconsistências.

A função `analisarArquivoLogsReconciliacao(caminho)` permite realizar a mesma análise a partir de um arquivo local.

A leitura utiliza UTF-8 e não modifica o arquivo original.

### 18.3. Comando operacional

O comando está implementado em:

`scripts/analyze-refund-logs.js`

Pode ser executado por meio de:

`npm run analyze:refund-logs -- ./caminho/arquivo.jsonl`

O comando imprime um relatório JSON com os resultados da análise.

Códigos de saída:

- `0`: nenhuma inconsistência identificada nos registros analisados.
- `1`: inconsistências identificadas ou linhas JSON não interpretáveis.
- `2`: argumento inválido ou falha na leitura/análise.

### 18.4. Limitações

O comando não coleta logs automaticamente e não verifica se todas as execuções esperadas estão representadas no arquivo.

O resultado `integro: true` refere-se somente aos registros reconhecidos e analisados. Não comprova a completude da coleta.

O comando não acessa o banco de dados, não chama o Mercado Pago e não executa reconciliação financeira.

### 18.5. Testes

A implementação possui testes automatizados em:

- `tests/refund-reconciliation.logs.test.js`
- `tests/analyze-refund-logs.script.test.js`

Os testes abrangem leitura, filtragem, análise de integridade, códigos de saída e tratamento de erros.

## 19. Verificação de completude operacional

A verificação de completude compara os registros de execução
da reconciliação com um manifesto independente de execuções
esperadas.

Essa análise complementa a verificação de integridade dos
logs. Enquanto a integridade identifica inconsistências entre
eventos finais e alertas, a completude identifica execuções
esperadas que não aparecem nos registros.

### 19.1. Formato do manifesto

O manifesto deve ser um arquivo JSON com `schemaVersion: 1`
e uma lista `expectedExecutions`.

Exemplo:

```json
{
  "schemaVersion": 1,
  "expectedExecutions": [
    {
      "executionId": "550e8400-e29b-41d4-a716-446655440000"
    },
    {
      "executionId": "550e8400-e29b-41d4-a716-446655440001",
      "expectedEvent": "REFUND_RECONCILIATION_COMPLETED"
    }
  ]
}
```

O campo `executionId` é obrigatório e deve ser um UUIDv4.

O campo `expectedEvent` é opcional. Quando informado,
deve corresponder a um dos eventos finais reconhecidos:

- `REFUND_RECONCILIATION_COMPLETED`
- `REFUND_RECONCILIATION_SKIPPED_LOCKED`
- `REFUND_RECONCILIATION_FAILED`

O manifesto precisa ser produzido a partir de uma fonte
independente dos logs analisados. Caso contrário, a análise
não consegue detectar de maneira confiável execuções
que deveriam ter ocorrido, mas não foram registradas.

### 19.2. Execução do comando

Análise de integridade sem manifesto:

```powershell
npm run analyze:refund-logs -- "caminho\logs.jsonl"
```

Análise combinada de integridade e completude:

```powershell
npm run analyze:refund-logs -- "caminho\logs.jsonl" "caminho\manifesto.json"
```

O comando realiza apenas leitura dos arquivos informados.
Não executa reconciliação financeira, pagamentos,
estornos ou alterações no banco de dados.

### 19.3. Indicadores de completude

- `completo`: informa se a análise de completude foi aprovada.
- `totalEsperadas`: quantidade de execuções distintas esperadas.
- `totalEncontradas`: quantidade de execuções esperadas encontradas.
- `totalAusentes`: quantidade de execuções esperadas não encontradas.
- `totalInesperadas`: quantidade de execuções encontradas fora do manifesto.
- `problemas`: lista das inconsistências identificadas.

Os tipos de problema incluem:

- `MISSING_EXECUTION`: execução esperada ausente.
- `UNEXPECTED_EXECUTION`: execução encontrada fora do manifesto.
- `UNEXPECTED_EVENT`: evento final diferente do esperado.
- `DUPLICATE_EXPECTED_EXECUTION`: identificador repetido no manifesto.

### 19.4. Critérios de aprovação

Quando o manifesto é informado, o relatório apresenta:

- `integridade`: resultado da correlação entre eventos e alertas.
- `completude`: resultado da comparação com o manifesto.
- `aprovado`: verdadeiro somente quando integridade e completude
  estão aprovadas e não existem linhas JSON inválidas.

Códigos de saída:

- `0`: análise aprovada.
- `1`: inconsistências identificadas ou linhas JSON inválidas.
- `2`: erro de entrada, leitura ou manifesto inválido.

### 19.5. Limitações

A análise depende da qualidade e independência do manifesto.
Ela não comprova que uma operação financeira foi efetivamente
realizada, nem substitui a consulta às fontes oficiais do
provedor de pagamentos.

A ausência de uma execução nos logs indica ausência de
evidência no conjunto analisado, não necessariamente ausência
da execução no ambiente de origem.

O manifesto de exemplo em `tests/fixtures/` contém
identificadores fictícios e destina-se exclusivamente a testes.

A funcionalidade deve permanecer independente da execução
financeira, com `ENABLE_REFUND_RECONCILIATION=false`
durante as validações locais.

## 20. Validação de consistência temporal

A análise temporal verifica se os eventos finais e alertas
operacionais da reconciliação possuem timestamps válidos e
estão dentro de uma janela UTC previamente definida.

### 20.1. Propagação de timestamps

O executor registra um timestamp ISO 8601 UTC no evento final.

O alerta operacional herda esse timestamp quando disponível,
preservando a referência temporal da execução.

Registros antigos sem timestamp continuam compatíveis com
os analisadores anteriores.

### 20.2. Validações realizadas

- MISSING_TIMESTAMP: timestamp ausente.
- INVALID_TIMESTAMP: timestamp inválido ou fora do formato esperado.
- BEFORE_WINDOW: registro anterior ao início da janela.
- AFTER_WINDOW: registro posterior ao fim da janela.
- ALERT_BEFORE_EVENT: alerta anterior ao evento correspondente.
- INVALID_RECORD: registro inválido.

Os limites da janela são inclusivos.

A ordem das linhas no arquivo não determina a ordem temporal
dos acontecimentos.

### 20.3. Utilização programática

```javascript
import { analisarLogsComValidacaoTemporalReconciliacao } from "../src/modules/monitoring/refund-reconciliation.logs.js";

const resultado = analisarLogsComValidacaoTemporalReconciliacao(
  conteudoJsonl,
  {
    inicio: "2026-11-20T10:00:00.000Z",
    fim: "2026-11-20T12:00:00.000Z",
  },
  manifestoOpcional,
);
```

O terceiro argumento é opcional. Quando omitido, a análise
de completude não é executada.

O resultado contém:

- aprovado
- integridade
- temporal
- completude
- linhasIgnoradas
- linhasInvalidas

### 20.4. Compatibilidade

As funções existentes de análise de logs continuam disponíveis
sem exigência de timestamps.

A validação temporal é opcional e precisa ser solicitada
explicitamente.

### 20.5. Limitações

A análise temporal é somente leitura.

Ela não consulta o Mercado Pago, não acessa o banco de dados,
não executa reconciliações e não altera pagamentos.

Como o alerta herda o timestamp do evento, esta implementação
não mede o atraso real de emissão do alerta.

A validação temporal está disponível pela API programática.
O comando analyze:refund-logs ainda não aceita uma janela
temporal como argumento.

## 21. Monitoramento de prazos das execuções de reconciliação

### 21.1. Objetivo

O monitoramento de prazos permite identificar execuções de
reconciliação concluídas dentro do prazo, concluídas com atraso,
pendentes ou ausentes após o vencimento.

A análise utiliza um manifesto de execuções esperadas e os
registros operacionais disponíveis.

A funcionalidade é exclusivamente analítica e não executa
reembolsos, alterações financeiras ou operações no banco de dados.

### 21.2. Manifesto de execuções com prazos

O manifesto mantém a versão 1 do schema e permite adicionar
a propriedade opcional `expectedBy` às execuções esperadas.

Exemplo:

```json
{
  "schemaVersion": 1,
  "expectedExecutions": [
    {
      "executionId": "550e8400-e29b-41d4-a716-446655440000",
      "expectedEvent": "REFUND_RECONCILIATION_COMPLETED",
      "expectedBy": "2026-11-24T18:00:00.000Z"
    }
  ]
}
```

Regras:

- `executionId` deve ser um UUID v4 válido.
- Identificadores duplicados não são permitidos.
- Identificadores são normalizados para letras minúsculas.
- `expectedEvent` é opcional.
- `expectedBy` é opcional.
- Quando informado, `expectedBy` deve ser um timestamp UTC válido.
- O formato temporal exigido é `YYYY-MM-DDTHH:mm:ss.SSSZ`.
- Datas inexistentes no calendário são rejeitadas.
- A referência temporal deve ser informada explicitamente.
- Manifestos sem prazos permanecem compatíveis.

### 21.3. Classificações operacionais

| Status            | Descrição                                            |
| ----------------- | ---------------------------------------------------- |
| ON_TIME           | Evento final registrado dentro do prazo.             |
| LATE              | Evento final registrado após o prazo.                |
| PENDING           | Evento final ausente, mas prazo ainda não vencido.   |
| OVERDUE           | Evento final ausente após o vencimento do prazo.     |
| INVALID_TIMESTAMP | Evento final com timestamp ausente ou inválido.      |
| NO_DEADLINE       | Execução esperada sem prazo definido.                |
| DUPLICATE_EVENT   | Mais de um evento final considerado para a execução. |

Os eventos terminais considerados são:

- REFUND_RECONCILIATION_COMPLETED
- REFUND_RECONCILIATION_SKIPPED_LOCKED
- REFUND_RECONCILIATION_FAILED

Alertas não são considerados evidências independentes
de execução.

Eventos com timestamps válidos posteriores à referência
são desconsiderados na análise de prazos.

A ordem de prioridade das classificações é:

1. DUPLICATE_EVENT.
2. INVALID_TIMESTAMP.
3. NO_DEADLINE.
4. PENDING ou OVERDUE, quando não existe evento considerado.
5. ON_TIME ou LATE, quando existe evento válido.

### 21.4. Regras de aprovação

A análise de prazos é reprovada quando existe pelo menos
uma ocorrência de:

- LATE
- OVERDUE
- INVALID_TIMESTAMP
- DUPLICATE_EVENT

As classificações ON_TIME, PENDING e NO_DEADLINE
não representam problemas de prazo.

Um evento registrado exatamente no prazo é considerado
pontual.

Uma execução sem evento permanece pendente quando a
referência é exatamente igual ao prazo.

O vencimento é caracterizado quando a referência
ultrapassa o prazo.

O atraso é calculado em milissegundos:

- ON_TIME: zero.
- LATE: timestamp do evento menos o prazo esperado.
- OVERDUE: referência temporal menos o prazo esperado.
- Demais classificações: null.

### 21.5. Utilização programática

O analisador está disponível em:

`src/modules/monitoring/refund-reconciliation.deadline.js`

Exemplo de utilização:

```javascript
import { analisarPrazosReconciliacao } from "./src/modules/monitoring/refund-reconciliation.deadline.js";

const resultado = analisarPrazosReconciliacao(manifesto, registros, {
  referencia: "2026-11-24T21:00:00.000Z",
});
```

A integração com os logs operacionais está disponível em:

`src/modules/monitoring/refund-reconciliation.logs.js`

Exemplo de utilização:

```javascript
import { analisarLogsComPrazosReconciliacao } from "./src/modules/monitoring/refund-reconciliation.logs.js";

const resultado = analisarLogsComPrazosReconciliacao(conteudo, manifesto, {
  referencia: "2026-11-24T21:00:00.000Z",
});
```

O conteúdo deve ser fornecido como string contendo
os registros operacionais em formato JSONL.

A aprovação consolidada exige:

- Integridade dos registros.
- Aprovação da análise de prazos.
- Ausência de linhas JSON inválidas detectadas pelo extrator.

As funções de análise existentes permanecem disponíveis
sem alterações em seus contratos.

### 21.6. Estrutura do resultado

O analisador de prazos retorna:

- aprovado
- referencia
- totalEsperadas
- totalProblemas
- indicadores
- resultados

Exemplo:

```json
{
  "aprovado": false,
  "referencia": "2026-11-24T21:00:00.000Z",
  "totalEsperadas": 5,
  "totalProblemas": 2,
  "indicadores": {
    "ON_TIME": 1,
    "LATE": 1,
    "PENDING": 1,
    "OVERDUE": 1,
    "INVALID_TIMESTAMP": 0,
    "NO_DEADLINE": 1,
    "DUPLICATE_EVENT": 0
  }
}
```

O exemplo acima apresenta somente os indicadores consolidados.

Cada item da propriedade `resultados` contém:

- executionId
- expectedBy
- timestamp
- status
- atrasoMs

A função integrada de análise de logs retorna:

- aprovado
- integridade
- prazos
- linhasIgnoradas
- linhasInvalidas

A propriedade `prazos` contém o resultado completo
do analisador de prazos.

### 21.7. Diferenças entre completude e pontualidade

A análise de completude verifica a presença das execuções
esperadas no conjunto de registros.

A análise de pontualidade considera os prazos individuais
e a referência temporal informada.

Uma execução ausente pode ser classificada como
MISSING_EXECUTION na análise de completude e PENDING
na análise de prazos.

A aprovação da análise de prazos não implica aprovação
da análise de completude.

Da mesma forma, um evento terminal FAILED pode ser
classificado como ON_TIME.

Pontualidade não representa sucesso financeiro.

A correspondência entre o evento registrado e o
expectedEvent deve ser verificada pelo analisador
de completude.

### 21.8. Limitações e garantias operacionais

- A análise depende da qualidade e independência do manifesto.
- A ausência de registros não comprova que uma execução
  deixou efetivamente de acontecer.
- A aprovação indica ausência de problemas detectados
  pelas regras aplicadas.
- Manifestos vazios ou sem prazos podem ser aprovados,
  sem representar cobertura operacional suficiente.
- A integridade considera todos os registros extraídos.
- A análise de prazos considera eventos até a referência.
- O resultado integrado não representa uma análise
  retrospectiva integral.
- A integração não substitui a validação de completude
  ou de consistência temporal.
- A funcionalidade ainda não está disponível pela CLI.
- A identificação automática de tarefas que nunca iniciaram
  depende de um identificador conhecido antes da execução.
- Nenhuma operação financeira é realizada pelo analisador.
- Nenhuma alteração no banco de dados é realizada.

### 21.9. Cobertura de testes

Os testes unitários estão disponíveis em:

`tests/refund-reconciliation.deadline.test.js`

Os testes de integração estão disponíveis em:

`tests/refund-reconciliation.logs.test.js`

O manifesto de referência está disponível em:

`tests/fixtures/refund-reconciliation.expected-deadlines.json`

Cobertura validada nesta etapa:

- 34 testes unitários do analisador de prazos.
- 16 novos testes de integração com os logs.
- 50 novos testes automatizados.
- 123 testes aprovados nos cinco módulos relacionados.

Execução dos testes específicos:

```bash
npx vitest run tests/refund-reconciliation.deadline.test.js tests/refund-reconciliation.logs.test.js --reporter=verbose
```

A funcionalidade não exige a ativação do executor
de reconciliação.

## 22. Monitoramento de execuções agendadas e correlação operacional

### 22.1. Objetivo

O monitoramento de execuções agendadas permite correlacionar
o planejamento operacional da reconciliação de reembolsos
com os eventos terminais efetivamente registrados.

A funcionalidade permite:

- Identificar uma execução antes de seu início.
- Correlacionar execuções planejadas com eventos e alertas.
- Identificar execuções futuras e pendentes.
- Detectar execuções sem evidência terminal após o prazo.
- Detectar eventos anteriores ao horário planejado.
- Detectar eventos registrados após o prazo esperado.
- Consolidar integridade, completude, consistência temporal
  e pontualidade.
- Realizar análises retrospectivas com referência explícita.

A funcionalidade não implementa um agendador automático.

### 22.2. Identificador antecipado de execução

O executor permite receber um executionId previamente
definido por um componente externo.

O módulo responsável pela validação está disponível em:

`src/modules/monitoring/refund-reconciliation.execution-id.js`

Funções disponíveis:

- validarExecutionId
- normalizarExecutionId
- resolverExecutionId

Regras:

- O identificador deve ser um UUID v4 válido.
- Identificadores válidos são normalizados para minúsculas.
- Quando o identificador não é fornecido, um novo UUID v4
  é gerado pelo executor.
- Somente undefined representa ausência de identificador.
- Valores nulos, vazios ou inválidos são rejeitados.
- Identificadores inválidos não são substituídos
  silenciosamente por novos identificadores.
- Cada nova tentativa operacional deve possuir um
  identificador próprio.

O mesmo identificador é propagado ao evento terminal
e ao alerta operacional correspondente.

O executionId não representa autorização financeira
nem substitui mecanismos de idempotência.

### 22.3. Configuração por variável de ambiente

O ponto de entrada do executor aceita a variável opcional:

`REFUND_RECONCILIATION_EXECUTION_ID`

Exemplo de configuração:

```env
ENABLE_REFUND_RECONCILIATION=false
REFUND_RECONCILIATION_EXECUTION_ID=550e8400-e29b-41d4-a716-446655440010
```

O exemplo mantém a execução financeira desativada.

Quando a variável de identificação estiver ausente,
o executor gera um novo UUID v4, desde que a execução
esteja devidamente autorizada.

Quando estiver presente, seu valor deverá ser válido.

Uma variável definida com valor vazio é considerada inválida.

A autorização financeira é verificada antes da importação
do executor financeiro pelo ponto de entrada.

A presença de um executionId não autoriza a reconciliação.

### 22.4. Manifesto de execuções agendadas

O manifesto representa o planejamento independente
das execuções esperadas.

O planejamento deve ser registrado antes do disparo
das respectivas execuções.

Exemplo:

```json
{
  "schemaVersion": 1,
  "expectedExecutions": [
    {
      "executionId": "550e8400-e29b-41d4-a716-446655440010",
      "scheduledAt": "2026-11-26T18:00:00.000Z",
      "expectedBy": "2026-11-26T18:30:00.000Z",
      "expectedEvent": "REFUND_RECONCILIATION_COMPLETED"
    },
    {
      "executionId": "550e8400-e29b-41d4-a716-446655440011",
      "scheduledAt": "2026-11-26T19:00:00.000Z",
      "expectedBy": "2026-11-26T19:30:00.000Z"
    }
  ]
}
```

Propriedades:

| Propriedade        | Obrigatória | Descrição                              |
| ------------------ | ----------- | -------------------------------------- |
| schemaVersion      | Sim         | Versão do contrato do manifesto.       |
| expectedExecutions | Sim         | Lista de execuções planejadas.         |
| executionId        | Sim         | Identificador UUID v4 da execução.     |
| scheduledAt        | Sim         | Horário planejado para a execução.     |
| expectedBy         | Sim         | Prazo esperado para o evento terminal. |
| expectedEvent      | Não         | Evento terminal esperado.              |

O manifesto não representa uma autorização de execução.

### 22.5. Validação do planejamento

O módulo responsável pela validação está disponível em:

`src/modules/monitoring/refund-reconciliation.schedule.js`

Função disponível:

`validarManifestoAgendamentoReconciliacao`

Regras:

- O manifesto deve ser um objeto válido.
- schemaVersion deve ser igual a 1.
- expectedExecutions deve ser um array.
- Cada execução deve possuir um UUID v4 válido.
- Identificadores duplicados são rejeitados.
- A comparação de identificadores considera sua
  representação normalizada.
- scheduledAt e expectedBy são obrigatórios.
- Os timestamps devem utilizar o formato UTC
  YYYY-MM-DDTHH:mm:ss.SSSZ.
- Datas inexistentes no calendário são rejeitadas.
- expectedBy deve ser estritamente posterior a scheduledAt.
- expectedEvent, quando informado, deve representar
  um evento terminal reconhecido.

A validação retorna um novo manifesto normalizado,
sem modificar o objeto original.

Propriedades não reconhecidas são descartadas
do manifesto normalizado.

Manifestos vazios são permitidos.

Manifestos antigos continuam disponíveis para utilização
nos respectivos analisadores anteriores, mas não atendem
ao novo contrato de agendamento quando não possuem
os campos temporais obrigatórios.

### 22.6. Correlação entre planejamento e execução

O analisador operacional está disponível em:

`src/modules/monitoring/refund-reconciliation.operational.js`

Função disponível:

`analisarOperacaoReconciliacao`

A correlação é realizada por executionId.

Os eventos terminais reconhecidos são:

- REFUND_RECONCILIATION_COMPLETED
- REFUND_RECONCILIATION_SKIPPED_LOCKED
- REFUND_RECONCILIATION_FAILED

Alertas são utilizados como evidências complementares
de integridade operacional.

Um alerta isolado não comprova a existência
de um evento terminal.

Registros operacionais sem identificadores válidos
são considerados problemáticos pelo novo analisador.

### 22.7. Classificações operacionais

| Status            | Descrição                                                           |
| ----------------- | ------------------------------------------------------------------- |
| SCHEDULED         | Execução futura sem evento terminal observado.                      |
| PENDING           | Execução dentro da janela planejada, sem evento terminal observado. |
| ON_TIME           | Evento terminal registrado dentro da janela planejada.              |
| LATE              | Evento terminal registrado após o prazo esperado.                   |
| OVERDUE           | Evento terminal ausente após o vencimento do prazo.                 |
| BEFORE_SCHEDULE   | Evento terminal registrado antes do horário planejado.              |
| INVALID_TIMESTAMP | Evento terminal com timestamp ausente ou inválido.                  |
| DUPLICATE_EVENT   | Mais de um evento terminal observado para a execução.               |

A ordem de classificação considera:

1. Existência de eventos terminais duplicados.
2. Ausência de evento terminal.
3. Validade do timestamp do evento.
4. Ocorrência anterior ao horário planejado.
5. Ocorrência dentro ou após o prazo esperado.

Os limites temporais são inclusivos.

Um evento registrado exatamente em scheduledAt
ou expectedBy é considerado ON_TIME.

Uma execução sem evento permanece PENDING quando
a referência é exatamente igual a expectedBy.

O vencimento ocorre somente quando a referência
ultrapassa expectedBy.

A classificação NO_DEADLINE não é utilizada neste
analisador, pois o prazo é obrigatório.

O atraso é representado em milissegundos:

- ON_TIME: zero.
- LATE: timestamp do evento menos expectedBy.
- OVERDUE: referência menos expectedBy.
- Demais classificações: null.

### 22.8. Análise retrospectiva

A referência temporal deve ser informada explicitamente.

Exemplo:

```javascript
const referencia = "2026-11-26T20:45:00.000Z";
```

Registros com timestamps válidos posteriores à referência
são excluídos do conjunto observado.

Registros com timestamps ausentes ou inválidos
não são descartados silenciosamente.

Os analisadores integrados recebem o conjunto observado
de registros, permitindo uma avaliação consistente
em relação à referência informada.

A análise retrospectiva considera os timestamps
registrados nos eventos e alertas.

Ela não representa uma reconstrução independente
do momento em que cada registro foi efetivamente
recebido ou armazenado.

### 22.9. Integração com os analisadores existentes

O analisador operacional consolida:

- Integridade dos registros.
- Completude das execuções esperadas.
- Consistência temporal.
- Monitoramento de prazos.
- Correlação com o planejamento.

Exemplo de utilização:

```javascript
import { analisarOperacaoReconciliacao } from "./src/modules/monitoring/refund-reconciliation.operational.js";

const resultado = analisarOperacaoReconciliacao(manifesto, registros, {
  referencia: "2026-11-26T20:45:00.000Z",
});
```

Os relatórios individuais permanecem disponíveis
no resultado consolidado.

Problemas de completude relacionados exclusivamente
à ausência de eventos de execuções SCHEDULED ou PENDING
não provocam reprovação operacional.

O relatório original de completude permanece inalterado.

Consequentemente, a propriedade completude.completo
pode ser false enquanto a propriedade aprovado
do analisador operacional é true.

### 22.10. Integração com conteúdo JSONL

A integração está disponível em:

`src/modules/monitoring/refund-reconciliation.logs.js`

Função disponível:

`analisarLogsComAgendamentoReconciliacao`

Exemplo:

```javascript
import { analisarLogsComAgendamentoReconciliacao } from "./src/modules/monitoring/refund-reconciliation.logs.js";

const resultado = analisarLogsComAgendamentoReconciliacao(conteudo, manifesto, {
  referencia: "2026-11-26T20:45:00.000Z",
});
```

O conteúdo deve ser fornecido como string.

O extrator existente é utilizado para identificar
os registros relacionados à reconciliação.

São suportados:

- Separadores de linha LF e CRLF.
- Linhas vazias.
- Mensagens informativas comuns.
- Registros JSON de outros módulos.
- Registros operacionais em ordem diferente
  da ordem cronológica.

Linhas JSON malformadas detectadas pelo extrator
provocam reprovação do resultado integrado.

O resultado retorna:

- aprovado
- operacional
- linhasIgnoradas
- linhasInvalidas

A propriedade operacional contém o relatório completo
do analisador operacional.

### 22.11. Leitura de arquivos físicos

A análise também pode ser realizada diretamente
sobre arquivos JSONL.

Função disponível:

`analisarArquivoLogsComAgendamentoReconciliacao`

Exemplo:

```javascript
import { analisarArquivoLogsComAgendamentoReconciliacao } from "./src/modules/monitoring/refund-reconciliation.logs.js";

const resultado = await analisarArquivoLogsComAgendamentoReconciliacao(
  "./logs/refund-reconciliation.jsonl",
  manifesto,
  {
    referencia: "2026-11-26T20:45:00.000Z",
  },
);
```

O caminho apresentado é ilustrativo.

A função:

- Realiza leitura assíncrona.
- Utiliza codificação UTF-8.
- Reutiliza o analisador de conteúdo JSONL.
- Rejeita caminhos inválidos.
- Propaga erros de leitura.
- Não cria arquivos de logs.
- Não modifica o conteúdo original.

A análise de arquivos físicos não exige
a ativação do executor financeiro.

### 22.12. Critérios de aprovação operacional

As classificações permitidas são:

- SCHEDULED
- PENDING
- ON_TIME

As classificações problemáticas são:

- LATE
- OVERDUE
- BEFORE_SCHEDULE
- INVALID_TIMESTAMP
- DUPLICATE_EVENT

Também provocam reprovação os problemas detectados
pelas validações integradas, incluindo:

- Identificadores inválidos.
- Eventos inconsistentes.
- Eventos terminais inesperados.
- Execuções não previstas no manifesto.
- Alertas ausentes, órfãos ou duplicados.
- Alertas inconsistentes com seus eventos.
- Alertas temporalmente anteriores aos eventos.
- Registros operacionais inválidos.

A aprovação consolidada exige integridade,
consistência temporal, aprovação dos prazos
e ausência de problemas operacionais consolidados.

Na integração JSONL, também é exigida a ausência
de linhas JSON inválidas detectadas pelo extrator.

A aprovação operacional não representa sucesso financeiro.

Um evento FAILED ou SKIPPED_LOCKED pode ser pontual
e operacionalmente consistente.

Quando expectedEvent estiver definido, sua correspondência
também será considerada na análise.

### 22.13. Estrutura do resultado operacional

O analisador operacional retorna:

- aprovado
- referencia
- totalEsperadas
- totalRegistrosRecebidos
- totalRegistrosObservados
- totalRegistrosFuturos
- totalProblemas
- indicadores
- integridade
- completude
- temporal
- prazos
- problemas
- resultados

Cada item da propriedade resultados contém:

- executionId
- scheduledAt
- expectedBy
- expectedEvent
- timestamp
- event
- status
- atrasoMs

Cada problema consolidado contém:

- origem
- tipo
- executionId
- detalhe

As origens utilizadas são:

- OPERATIONAL
- INTEGRITY
- COMPLETENESS
- TEMPORAL

A propriedade totalProblemas representa a quantidade
de ocorrências diagnósticas consolidadas.

Uma mesma falha pode ser identificada por mais
de um analisador.

Portanto, totalProblemas não representa necessariamente
a quantidade de falhas independentes.

### 22.14. Segurança, limitações e responsabilidades

- O monitoramento não implementa um agendador automático.
- O manifesto deve ser produzido independentemente
  dos logs observados.
- A validação do manifesto não realiza persistência.
- A unicidade dos identificadores é verificada dentro
  do manifesto analisado.
- A reutilização entre manifestos independentes
  não é verificada automaticamente.
- A ausência de evento terminal não permite distinguir
  uma execução nunca iniciada de uma execução interrompida.
- A aprovação de um manifesto vazio não representa
  cobertura operacional suficiente.
- Execuções futuras e pendentes podem ser aprovadas
  sem que todas as execuções tenham sido concluídas.
- O executionId não substitui mecanismos de autorização,
  concorrência ou idempotência.
- Nenhuma política automática de novas tentativas
  é implementada.
- Nenhuma nova integração financeira é introduzida.
- Nenhuma operação financeira é realizada pelo analisador.
- Nenhuma alteração no banco de dados é realizada
  pelo analisador.
- A análise de execuções agendadas está disponível
  pela CLI de análise de logs no modo operacional,
  conforme documentado na seção 23.
- A CLI de análise não realiza o agendamento
  nem a execução financeira da reconciliação.

A configuração ENABLE_REFUND_RECONCILIATION deve
permanecer desativada durante testes e análises
que não exigem execução financeira real.

### 22.15. Cobertura de testes automatizados

Arquivos de testes específicos:

- tests/refund-reconciliation.execution-id.test.js
- tests/refund-reconciliation.schedule.test.js
- tests/refund-reconciliation.operational.test.js
- tests/refund-reconciliation.operational-logs.test.js
- tests/refund-reconciliation.operational-file.test.js

Testes complementares do executor:

- tests/reconcile-refunds.script.test.js
- tests/run-reconcile-refunds.test.js

Manifesto utilizado como referência:

`tests/fixtures/refund-reconciliation.scheduled-executions.json`

Cobertura adicionada nesta etapa:

| Grupo                                    | Novos testes |
| ---------------------------------------- | -----------: |
| Validação de identificadores             |           87 |
| Validação do planejamento                |           99 |
| Correlação no executor                   |           32 |
| Ampliação dos testes do ponto de entrada |           16 |
| Analisador operacional                   |           85 |
| Integração JSONL                         |           47 |
| Leitura de arquivos físicos              |           33 |
| Total                                    |          399 |

Resultados da regressão consolidada:

- 165 testes de integração operacional aprovados.
- 576 testes específicos de reconciliação aprovados.
- 897 testes gerais aprovados.
- 41 arquivos de testes aprovados.
- Nenhum teste reprovado.
- Nenhum teste pendente.

Execução dos testes específicos:

```bash
npx vitest run refund-reconciliation reconcile-refunds.script.test.js run-reconcile-refunds.test.js --reporter=dot
```

Execução da regressão geral:

```bash
npm test -- --reporter=dot
```

Os testes utilizam registros simulados, manifestos
de referência e arquivos temporários.

A execução financeira real não é necessária
para validar o monitoramento operacional.

## 23. Relatório consolidado de monitoramento operacional

### 23.1. Objetivo

O relatório consolidado de monitoramento operacional
tem como objetivo apresentar uma visão estruturada
das execuções planejadas de reconciliação de reembolsos.

A consolidação permite:

- Identificar a situação das execuções planejadas.
- Consolidar os estados operacionais.
- Apresentar indicadores quantitativos.
- Calcular indicadores percentuais.
- Agrupar diagnósticos por origem.
- Agrupar diagnósticos por tipo.
- Preservar os detalhes da análise operacional.
- Facilitar a interpretação automatizada dos resultados.
- Disponibilizar resultados em formato JSON.
- Permitir análises retrospectivas.
- Apoiar futuras integrações de monitoramento.

O relatório não executa a reconciliação financeira.

Sua responsabilidade é exclusivamente consolidar
e apresentar os resultados das análises existentes.

### 23.2. Arquitetura da consolidação

Módulo responsável:

`src/modules/monitoring/refund-reconciliation.report.js`

O módulo reutiliza as funções:

- analisarLogsComAgendamentoReconciliacao
- analisarArquivoLogsComAgendamentoReconciliacao

Essas funções estão disponíveis no módulo:

`src/modules/monitoring/refund-reconciliation.logs.js`

O fluxo de processamento consiste em:

1. Receber o conteúdo JSONL ou o caminho do arquivo.
2. Receber o manifesto de execuções planejadas.
3. Considerar a referência temporal da análise.
4. Executar a análise operacional existente.
5. Validar a estrutura do resultado recebido.
6. Consolidar os contadores operacionais.
7. Calcular os indicadores percentuais.
8. Agrupar os diagnósticos.
9. Preservar uma cópia independente da análise.
10. Retornar o relatório consolidado.

As regras de classificação operacional permanecem
sob responsabilidade dos analisadores existentes.

O módulo de relatório não substitui os mecanismos
de integridade, completude, consistência temporal
ou monitoramento de prazos.

### 23.3. Funções públicas

O módulo disponibiliza três funções públicas.

#### Consolidação de uma análise existente

`gerarRelatorioOperacionalReconciliacao(analise)`

Recebe o resultado integrado da análise operacional
de logs com agendamento.

A estrutura esperada contém:

- aprovado
- operacional
- linhasIgnoradas
- linhasInvalidas

A propriedade operacional deve conter o resultado
produzido pelo analisador operacional.

A função realiza a validação estrutural
e retorna o relatório consolidado.

A função é síncrona.

Não realiza leitura de arquivos físicos.

#### Consolidação a partir de conteúdo JSONL

`gerarRelatorioLogsReconciliacao(conteudo, manifesto, { referencia })`

Recebe:

- Conteúdo JSONL em formato de string.
- Manifesto de execuções planejadas.
- Referência temporal da análise.

A função reutiliza o analisador integrado de logs
com agendamento e consolida o resultado produzido.

A função é síncrona.

#### Consolidação a partir de arquivo físico

`gerarRelatorioArquivoReconciliacao(caminho, manifesto, { referencia })`

Recebe:

- Caminho do arquivo de logs JSONL.
- Manifesto de execuções planejadas.
- Referência temporal da análise.

A função reutiliza o mecanismo existente
de leitura assíncrona de arquivos.

O conteúdo é interpretado utilizando UTF-8.

A função retorna uma Promise contendo
o relatório consolidado.

Erros de leitura e de validação são propagados
ao componente responsável pela chamada.

Nenhuma das três funções realiza operações financeiras.

### 23.4. Versionamento e identificação

O relatório utiliza a propriedade schemaVersion
para identificar a versão do seu contrato.

Versão atual:

`schemaVersion: 1`

O identificador do relatório é:

`REFUND_RECONCILIATION_OPERATIONAL_REPORT`

Esse identificador é disponibilizado
na propriedade event.

O identificador representa o tipo de relatório.

Não representa um evento terminal
de execução da reconciliação.

O versionamento do relatório é independente
do versionamento do manifesto de execuções.

A versão atual estabelece o contrato inicial
do relatório consolidado.

Alterações incompatíveis nesse contrato deverão
ser consideradas em futuras revisões de versionamento.

### 23.5. Estrutura do relatório consolidado

O relatório possui oito propriedades principais.

| Propriedade   | Tipo    | Responsabilidade                        |
| ------------- | ------- | --------------------------------------- |
| schemaVersion | number  | Versão do contrato                      |
| event         | string  | Identificador do relatório              |
| referencia    | string  | Referência temporal utilizada           |
| aprovado      | boolean | Resultado integrado de aprovação        |
| resumo        | object  | Contadores operacionais consolidados    |
| indicadores   | object  | Indicadores percentuais                 |
| diagnosticos  | object  | Agrupamento dos problemas identificados |
| analise       | object  | Cópia independente da análise original  |

A propriedade referencia utiliza o formato UTC:

`YYYY-MM-DDTHH:mm:ss.sssZ`

Exemplo:

`2026-11-26T20:45:00.000Z`

A referência representa o instante considerado
na análise operacional.

Não representa necessariamente o momento
em que o relatório foi gerado.

O relatório consolidado não adiciona uma propriedade
timestamp variável ao seu nível principal.

A propriedade analise preserva o resultado integrado,
incluindo:

- aprovado
- operacional
- linhasIgnoradas
- linhasInvalidas

Os detalhes dos analisadores existentes
permanecem disponíveis nessa propriedade.

### 23.6. Validação estrutural da análise

Antes de gerar o relatório, o módulo valida
a estrutura da análise operacional recebida.

São verificadas:

- Existência de um objeto de análise válido.
- Existência de um objeto operacional válido.
- Propriedades de aprovação booleanas.
- Referência temporal UTC válida.
- Existência dos contadores obrigatórios.
- Existência dos oito indicadores operacionais.
- Existência do array de resultados.
- Existência do array de problemas.
- Classificações operacionais reconhecidas.
- Origens diagnósticas reconhecidas.
- Tipos de diagnóstico não vazios.
- Existência dos sub-relatórios obrigatórios.

Os contadores validados devem ser números inteiros
seguros e não negativos.

Os sub-relatórios obrigatórios são:

- integridade
- completude
- temporal
- prazos

Cada sub-relatório deve ser um objeto válido.

A validação estrutural não reexecuta integralmente
as regras internas dos sub-relatórios.

A responsabilidade pela análise de domínio
permanece nos analisadores existentes.

Estruturas incompatíveis são rejeitadas
por meio de TypeError.

### 23.7. Consistência dos resultados consolidados

Além da validação estrutural, o módulo verifica
a consistência entre os contadores recebidos.

A soma dos oito estados operacionais deve
corresponder ao total de execuções esperadas.

A quantidade de registros observados somada
à quantidade de registros futuros deve corresponder
ao total de registros recebidos.

A quantidade de itens do array de resultados
deve corresponder ao total de execuções esperadas.

A distribuição das classificações no array
de resultados deve corresponder aos indicadores
operacionais recebidos.

A quantidade de problemas consolidados deve
corresponder ao contador totalProblemas.

A aprovação integrada deve corresponder à expressão:

```javascript
operacional.aprovado && analise.linhasInvalidas === 0;
```

Divergências entre essas informações provocam
a rejeição da geração do relatório.

O módulo não corrige automaticamente
resultados operacionais inconsistentes.

A consolidação não recalcula integralmente
a aprovação de domínio.

O resultado de aprovação é preservado
a partir da análise integrada validada.

A aprovação do relatório não representa
confirmação de sucesso financeiro.

### 23.8. Resumo quantitativo

A propriedade `resumo` apresenta 17 contadores
consolidados da análise operacional.

Todos os contadores são representados por números
inteiros não negativos.

| Propriedade                 | Descrição                                                      |
| --------------------------- | -------------------------------------------------------------- |
| totalPlanejadas             | Total de execuções esperadas no manifesto.                     |
| totalAgendadas              | Execuções classificadas como SCHEDULED.                        |
| totalPendentes              | Execuções classificadas como PENDING.                          |
| totalPontuais               | Execuções classificadas como ON_TIME.                          |
| totalAtrasadas              | Execuções classificadas como LATE.                             |
| totalVencidas               | Execuções classificadas como OVERDUE.                          |
| totalAntecipadas            | Execuções classificadas como BEFORE_SCHEDULE.                  |
| totalTimestampsInvalidos    | Execuções classificadas como INVALID_TIMESTAMP.                |
| totalDuplicadas             | Execuções classificadas como DUPLICATE_EVENT.                  |
| totalComEvidenciaTerminal   | Execuções planejadas com evidência de evento terminal.         |
| totalExecucoesProblematicas | Execuções planejadas com classificação problemática.           |
| totalDiagnosticos           | Quantidade de ocorrências diagnósticas consolidadas.           |
| totalRegistrosRecebidos     | Quantidade de registros recebidos pelo analisador operacional. |
| totalRegistrosObservados    | Quantidade de registros considerados na análise.               |
| totalRegistrosFuturos       | Quantidade de registros excluídos por referência temporal.     |
| linhasIgnoradas             | Quantidade de linhas ignoradas pelo extrator JSONL.            |
| linhasInvalidas             | Quantidade de linhas JSON inválidas detectadas pelo extrator.  |

Os oito estados operacionais são mutuamente exclusivos
para cada execução planejada.

A soma dos contadores correspondentes aos oito estados
deve ser igual ao totalPlanejadas.

Os contadores agregados não representam novos estados
operacionais.

Uma execução pode contribuir simultaneamente para
seu estado individual e para um contador agregado.

### 23.9. Evidência terminal

O contador `totalComEvidenciaTerminal` considera
as seguintes classificações:

- ON_TIME
- LATE
- BEFORE_SCHEDULE
- INVALID_TIMESTAMP
- DUPLICATE_EVENT

A fórmula utilizada é:

```javascript
totalComEvidenciaTerminal =
  totalPontuais +
  totalAtrasadas +
  totalAntecipadas +
  totalTimestampsInvalidos +
  totalDuplicadas;
```

A existência de evidência terminal não significa
que o evento seja válido, pontual ou consistente.

Eventos duplicados e eventos com timestamps inválidos
também representam evidências de execução.

Cada execução planejada contribui no máximo
uma vez para esse contador.

Execuções inesperadas, não previstas no manifesto,
não aumentam esse indicador.

As classificações SCHEDULED, PENDING e OVERDUE
não são consideradas evidências terminais.

O indicador não representa sucesso financeiro
nem confirmação de reembolso.

### 23.10. Execuções problemáticas

O contador `totalExecucoesProblematicas` considera
as seguintes classificações:

- LATE
- OVERDUE
- BEFORE_SCHEDULE
- INVALID_TIMESTAMP
- DUPLICATE_EVENT

A fórmula utilizada é:

```javascript
totalExecucoesProblematicas =
  totalAtrasadas +
  totalVencidas +
  totalAntecipadas +
  totalTimestampsInvalidos +
  totalDuplicadas;
```

Cada execução planejada contribui no máximo
uma vez para esse contador.

Esse contador não representa a quantidade total
de problemas detectados pelos analisadores.

Uma execução classificada como ON_TIME pode
apresentar problemas de integridade, como ausência
do alerta operacional correspondente.

Nesse cenário, a execução permanece pontual,
mas a aprovação consolidada pode ser negativa.

Portanto, totalExecucoesProblematicas igual a zero
não garante a aprovação do relatório.

### 23.11. Indicadores percentuais

A propriedade `indicadores` disponibiliza quatro
indicadores percentuais.

| Indicador                  | Numerador                   | Denominador                    |
| -------------------------- | --------------------------- | ------------------------------ |
| taxaPontualidade           | totalPontuais               | totalPontuais + totalAtrasadas |
| taxaEvidenciaTerminal      | totalComEvidenciaTerminal   | totalPlanejadas                |
| taxaExecucoesProblematicas | totalExecucoesProblematicas | totalPlanejadas                |
| taxaVencimento             | totalVencidas               | totalPlanejadas                |

O cálculo percentual utiliza a expressão:

```javascript
percentual = (numerador / denominador) * 100;
```

O resultado é arredondado para até duas casas decimais.

Os indicadores são representados por números JSON,
sem o símbolo de porcentagem.

Por exemplo, o valor 66.67 representa 66,67%.

O resultado não é uma string formatada.

Quando o denominador é igual a zero, o indicador
retorna null.

O valor null representa ausência de base de cálculo,
e não um percentual igual a zero.

#### Taxa de pontualidade

Considera exclusivamente as execuções classificadas
como ON_TIME ou LATE.

Execuções futuras, pendentes, vencidas, antecipadas,
duplicadas ou com timestamps inválidos não participam
do denominador desse indicador.

Uma taxa de pontualidade igual a 100 não garante
que todas as execuções planejadas tenham ocorrido.

#### Taxa de evidência terminal

Representa a proporção das execuções planejadas
que possuem evidência de evento terminal.

Não representa a proporção de execuções
financeiramente bem-sucedidas.

#### Taxa de execuções problemáticas

Representa a proporção das execuções planejadas
com classificação operacional problemática.

Não considera diretamente a quantidade
de diagnósticos de integridade ou completude.

#### Taxa de vencimento

Representa a proporção das execuções planejadas
classificadas como OVERDUE.

Execuções classificadas como LATE não participam
do numerador, pois possuem evidência terminal.

### 23.12. Exemplo de indicadores consolidados

Considere um manifesto com oito execuções planejadas,
distribuídas igualmente entre os oito estados operacionais.

| Estado            | Quantidade |
| ----------------- | ---------: |
| SCHEDULED         |          1 |
| PENDING           |          1 |
| ON_TIME           |          1 |
| LATE              |          1 |
| OVERDUE           |          1 |
| BEFORE_SCHEDULE   |          1 |
| INVALID_TIMESTAMP |          1 |
| DUPLICATE_EVENT   |          1 |

Nesse cenário:

- totalPlanejadas: 8
- totalComEvidenciaTerminal: 5
- totalExecucoesProblematicas: 5
- totalVencidas: 1

Os indicadores consolidados são:

```json
{
  "taxaPontualidade": 50,
  "taxaEvidenciaTerminal": 62.5,
  "taxaExecucoesProblematicas": 62.5,
  "taxaVencimento": 12.5
}
```

Os percentuais possuem denominadores distintos.

Portanto, não devem ser somados para produzir
um percentual operacional único.

### 23.13. Indicadores sem base de cálculo

Quando o manifesto não contém execuções planejadas,
os quatro indicadores retornam null.

Exemplo:

```json
{
  "taxaPontualidade": null,
  "taxaEvidenciaTerminal": null,
  "taxaExecucoesProblematicas": null,
  "taxaVencimento": null
}
```

Quando existem execuções planejadas, mas nenhuma
está classificada como ON_TIME ou LATE, somente
a taxaPontualidade fica necessariamente sem base
de cálculo.

Os demais indicadores utilizam totalPlanejadas
como denominador.

Um manifesto composto exclusivamente por execuções
futuras, sem registros observados, pode produzir:

```json
{
  "taxaPontualidade": null,
  "taxaEvidenciaTerminal": 0,
  "taxaExecucoesProblematicas": 0,
  "taxaVencimento": 0
}
```

A distinção entre null e zero deve ser preservada
por consumidores externos do relatório.

### 23.14. Agrupamento dos diagnósticos

A propriedade `diagnosticos` apresenta quatro campos.

| Propriedade     | Descrição                                            |
| --------------- | ---------------------------------------------------- |
| total           | Quantidade de ocorrências diagnósticas consolidadas. |
| porOrigem       | Quantidade de diagnósticos agrupados por origem.     |
| porTipo         | Quantidade de diagnósticos agrupados por tipo.       |
| linhasInvalidas | Quantidade de linhas JSON inválidas detectadas.      |

O agrupamento utiliza os problemas existentes
na análise operacional.

Nenhuma nova regra de diagnóstico é introduzida
pelo módulo de relatório.

#### Agrupamento por origem

As quatro origens reconhecidas são:

- INTEGRITY
- TEMPORAL
- COMPLETENESS
- OPERATIONAL

Todas as origens são apresentadas no relatório,
inclusive quando possuem quantidade igual a zero.

Exemplo:

```json
{
  "INTEGRITY": 2,
  "TEMPORAL": 1,
  "COMPLETENESS": 0,
  "OPERATIONAL": 3
}
```

O exemplo representa seis ocorrências diagnósticas.

A análise de prazos permanece disponível no
sub-relatório analise.operacional.prazos.

Não existe uma origem diagnóstica independente
denominada DEADLINE no contrato atual.

#### Agrupamento por tipo

Os diagnósticos também são agrupados pelo valor
da propriedade tipo.

Exemplo:

```json
{
  "LATE": 1,
  "MISSING_ALERT": 2,
  "OVERDUE": 1
}
```

Somente os tipos efetivamente encontrados
são incluídos nesse agrupamento.

Os tipos são ordenados lexicograficamente
durante a construção do objeto.

O agrupamento utiliza Map internamente,
evitando colisões com propriedades herdadas
de objetos JavaScript.

### 23.15. Interpretação dos diagnósticos

A propriedade diagnosticos.total deve corresponder
ao contador resumo.totalDiagnosticos.

A soma dos contadores porOrigem deve corresponder
ao total de diagnósticos.

A soma dos contadores porTipo também deve corresponder
ao total de diagnósticos.

Esses agrupamentos representam ocorrências,
e não necessariamente falhas independentes.

Uma mesma execução pode produzir vários diagnósticos.

Uma mesma inconsistência também pode ser identificada
por diferentes analisadores.

Por exemplo, uma execução duplicada pode produzir
diagnósticos de integridade e diagnósticos operacionais.

Os diagnósticos individuais permanecem disponíveis em:

`analise.operacional.problemas`

As classificações individuais permanecem disponíveis em:

`analise.operacional.resultados`

O contador linhasInvalidas é apresentado separadamente.

Ele não é automaticamente somado ao total
de diagnósticos operacionais.

A existência de linhas inválidas pode provocar
a reprovação do relatório mesmo quando o total
de diagnósticos operacionais é igual a zero.

Os consumidores do relatório devem considerar
a propriedade aprovado como resultado integrado
da análise.

Nenhum indicador percentual isolado substitui
os critérios de aprovação operacional.

### 23.16. Interface de linha de comando

O relatório consolidado está disponível por meio
da interface de análise de logs da reconciliação.

Script responsável:

`scripts/analyze-refund-logs.js`

Comando disponibilizado no package.json:

`analyze:refund-logs`

A interface disponibiliza três modos de análise:

- Análise de integridade.
- Análise de integridade com manifesto.
- Análise operacional consolidada.

Os modos existentes permanecem disponíveis.

A análise operacional consolidada precisa ser
solicitada explicitamente por meio da opção
`--operational`.

A interface de análise não executa a reconciliação
financeira e não realiza o agendamento de execuções.

### 23.17. Análise de integridade

A análise de integridade pode ser executada
informando somente o caminho do arquivo JSONL.

Exemplo:

```bash
npm run analyze:refund-logs -- logs.jsonl
```

Nesse modo, a interface utiliza a análise
de integridade existente.

Não é necessário informar um manifesto
de execuções esperadas.

Também não é necessário informar uma referência
temporal.

O identificador do relatório permanece:

`REFUND_RECONCILIATION_LOG_ANALYSIS`

A aprovação considera a integridade dos registros
e a ausência de linhas JSON inválidas.

### 23.18. Análise de integridade com manifesto

A análise de integridade com manifesto utiliza
dois argumentos posicionais.

Exemplo:

```bash
npm run analyze:refund-logs -- logs.jsonl manifesto.json
```

O primeiro argumento representa o caminho
do arquivo de logs.

O segundo argumento representa o caminho
do manifesto de execuções esperadas.

Nesse modo, são consideradas as análises
de integridade e completude.

O identificador do relatório permanece:

`REFUND_RECONCILIATION_LOG_ANALYSIS`

A opção operacional não é ativada automaticamente
pela presença de um manifesto.

A análise operacional precisa ser solicitada
explicitamente.

### 23.19. Análise operacional consolidada

A análise operacional consolidada exige:

- Arquivo de logs JSONL.
- Manifesto de execuções planejadas.
- Opção --operational.
- Opção --reference.
- Referência temporal UTC válida.

Exemplo:

```bash
npm run analyze:refund-logs -- logs.jsonl manifesto.json --operational --reference 2026-11-26T20:45:00.000Z
```

Nesse modo, a interface utiliza a função:

`gerarRelatorioArquivoReconciliacao`

O relatório retornado possui o identificador:

`REFUND_RECONCILIATION_OPERATIONAL_REPORT`

A versão inicial do contrato é representada
pela propriedade schemaVersion com valor 1.

O relatório contém os contadores consolidados,
os indicadores percentuais, os agrupamentos
diagnósticos e a análise operacional detalhada.

A referência temporal informada é utilizada
como base para a classificação das execuções.

### 23.20. Argumentos da interface

A interface reconhece os seguintes argumentos.

| Argumento        | Tipo            | Responsabilidade                           |
| ---------------- | --------------- | ------------------------------------------ |
| caminho          | Posicional      | Caminho do arquivo de logs JSONL.          |
| caminhoManifesto | Posicional      | Caminho do manifesto JSON.                 |
| --operational    | Opção           | Ativa o relatório operacional consolidado. |
| --reference      | Opção com valor | Define a referência temporal UTC.          |

O caminho do arquivo de logs é obrigatório
em todos os modos.

O caminho do manifesto é obrigatório
no modo operacional.

A opção --reference é obrigatória
no modo operacional.

A referência temporal não pode ser utilizada
isoladamente nos modos anteriores.

As opções podem ser informadas antes ou depois
dos argumentos posicionais.

A ordem relativa dos argumentos posicionais
deve ser preservada.

Caminhos contendo espaços devem ser delimitados
por aspas, conforme as regras do terminal utilizado.

A opção --reference deve receber seu valor
como um argumento separado.

O formato --reference=valor não é reconhecido
pela implementação atual.

Caminhos iniciados diretamente por hífen
são interpretados como opções.

Quando necessário, deve ser utilizado um caminho
relativo explícito ou um caminho absoluto.

### 23.21. Validação dos argumentos

A interpretação dos argumentos é realizada
pela função:

`interpretarArgumentosAnaliseLogs`

A interface rejeita:

- Ausência do caminho do arquivo de logs.
- Caminhos vazios.
- Argumentos inválidos.
- Quantidade excessiva de argumentos posicionais.
- Opções desconhecidas.
- Repetição da opção --operational.
- Repetição da opção --reference.
- Ausência do valor de --reference.
- Referência temporal inválida.
- Modo operacional sem manifesto.
- Modo operacional sem referência temporal.
- Referência temporal sem modo operacional.

A validação dos argumentos ocorre antes
da leitura dos arquivos.

A referência temporal deve utilizar o formato:

`YYYY-MM-DDTHH:mm:ss.sssZ`

Exemplo válido:

`2026-11-26T20:45:00.000Z`

Não são aceitos formatos com deslocamento
de fuso horário, ausência de milissegundos
ou datas inexistentes no calendário.

A referência explícita evita que o resultado
operacional dependa implicitamente do horário
de execução do comando.

### 23.22. Códigos de saída

A interface utiliza três códigos de saída.

| Código | Significado                                               |
| -----: | --------------------------------------------------------- |
|      0 | Análise concluída com aprovação.                          |
|      1 | Análise concluída sem aprovação.                          |
|      2 | Falha de argumentos, leitura, validação ou processamento. |

O código 0 representa aprovação analítica.

Não representa confirmação de sucesso financeiro.

O código 1 indica que a análise foi executada,
mas foram identificadas condições incompatíveis
com os critérios de aprovação.

O código 2 indica que não foi possível concluir
normalmente o processamento solicitado.

Exemplos de condições associadas ao código 2:

- Argumentos obrigatórios ausentes.
- Referência temporal inválida.
- Arquivo de logs inexistente.
- Arquivo de manifesto inexistente.
- Manifesto com JSON inválido.
- Manifesto incompatível com o contrato.
- Falha durante a geração do relatório.

A existência de linhas JSON inválidas no arquivo
de logs é tratada como resultado da análise.

Quando o processamento é concluído normalmente,
essas linhas provocam reprovação com código 1,
e não uma falha de processamento com código 2.

### 23.23. Saída JSON e integração automatizada

Os relatórios são disponibilizados em formato JSON
na saída padrão do processo.

A serialização utiliza indentação de dois espaços.

Mensagens de erro de processamento são direcionadas
à saída de erros do processo.

Para obter diretamente a saída JSON, sem o cabeçalho
normal de execução do npm, pode ser utilizado
o script Node.js.

Exemplo:

```bash
node scripts/analyze-refund-logs.js logs.jsonl manifesto.json --operational --reference 2026-11-26T20:45:00.000Z
```

Também é possível utilizar o modo silencioso do npm.

Exemplo:

```bash
npm run --silent analyze:refund-logs -- logs.jsonl manifesto.json --operational --reference 2026-11-26T20:45:00.000Z
```

O relatório operacional é serializado diretamente,
sem adicionar um timestamp variável de geração.

Os modos anteriores preservam o identificador
e o timestamp de geração existentes.

A saída JSON permite futuras integrações com:

- Ferramentas de monitoramento.
- Painéis administrativos.
- Processadores de relatórios.
- Sistemas de auditoria operacional.
- Rotinas automatizadas de análise.

Essas integrações não são implementadas
automaticamente pela geração do relatório.

### 23.24. Exemplo operacional com execuções futuras

Considere o manifesto de referência disponível em:

`tests/fixtures/refund-reconciliation.scheduled-executions.json`

O manifesto contém quatro execuções planejadas.

| Execução | Agendamento UTC  | Prazo UTC        |
| -------: | ---------------- | ---------------- |
|        1 | 2026-11-26 18:00 | 2026-11-26 18:30 |
|        2 | 2026-11-26 19:00 | 2026-11-26 19:30 |
|        3 | 2026-11-26 20:00 | 2026-11-26 20:30 |
|        4 | 2026-11-26 21:00 | 2026-11-26 21:30 |

Considere um arquivo JSONL vazio e a referência:

`2026-11-26T17:00:00.000Z`

Exemplo de execução:

```bash
node scripts/analyze-refund-logs.js logs-vazios.jsonl tests/fixtures/refund-reconciliation.scheduled-executions.json --operational --reference 2026-11-26T17:00:00.000Z
```

Todas as quatro execuções são futuras.

Resultados esperados:

| Indicador                   | Valor |
| --------------------------- | ----: |
| totalPlanejadas             |     4 |
| totalAgendadas              |     4 |
| totalPendentes              |     0 |
| totalVencidas               |     0 |
| totalComEvidenciaTerminal   |     0 |
| totalExecucoesProblematicas |     0 |
| totalDiagnosticos           |     0 |

Os indicadores percentuais são:

```json
{
  "taxaPontualidade": null,
  "taxaEvidenciaTerminal": 0,
  "taxaExecucoesProblematicas": 0,
  "taxaVencimento": 0
}
```

O resultado integrado de aprovação é true.

O código de saída esperado é 0.

A ausência de registros terminais não representa
uma falha operacional nesse cenário.

As execuções ainda não atingiram seus respectivos
horários de agendamento.

### 23.25. Exemplo operacional com execuções vencidas

Considere o mesmo manifesto de referência
e o mesmo arquivo JSONL vazio.

Altere somente a referência temporal para:

`2026-11-26T20:45:00.000Z`

Exemplo de execução:

```bash
node scripts/analyze-refund-logs.js logs-vazios.jsonl tests/fixtures/refund-reconciliation.scheduled-executions.json --operational --reference 2026-11-26T20:45:00.000Z
```

As três primeiras execuções ultrapassaram
seus respectivos prazos.

A quarta execução permanece futura.

Resultados esperados:

| Indicador                   | Valor |
| --------------------------- | ----: |
| totalPlanejadas             |     4 |
| totalAgendadas              |     1 |
| totalPendentes              |     0 |
| totalVencidas               |     3 |
| totalComEvidenciaTerminal   |     0 |
| totalExecucoesProblematicas |     3 |
| totalDiagnosticos           |     6 |

Os indicadores percentuais são:

```json
{
  "taxaPontualidade": null,
  "taxaEvidenciaTerminal": 0,
  "taxaExecucoesProblematicas": 75,
  "taxaVencimento": 75
}
```

O agrupamento consolidado de diagnósticos é:

```json
{
  "total": 6,
  "porOrigem": {
    "INTEGRITY": 0,
    "TEMPORAL": 0,
    "COMPLETENESS": 3,
    "OPERATIONAL": 3
  },
  "porTipo": {
    "MISSING_EXECUTION": 3,
    "OVERDUE": 3
  },
  "linhasInvalidas": 0
}
```

O resultado integrado de aprovação é false.

O código de saída esperado é 1.

As três execuções vencidas produzem seis ocorrências
diagnósticas, pois cada ausência é identificada
pela análise de completude e pela análise operacional.

Os exemplos desta seção apresentam recortes
dos resultados esperados.

Eles não representam a estrutura JSON completa
do relatório operacional.

### 23.26. Utilização programática

O relatório também pode ser utilizado diretamente
por outros módulos JavaScript.

Exemplo de consolidação a partir de conteúdo JSONL,
considerando um módulo localizado na raiz do projeto:

```javascript
import { gerarRelatorioLogsReconciliacao } from "./src/modules/monitoring/refund-reconciliation.report.js";

const manifesto = {
  schemaVersion: 1,
  expectedExecutions: [],
};

const relatorio = gerarRelatorioLogsReconciliacao("", manifesto, {
  referencia: "2026-11-26T20:45:00.000Z",
});

console.log(JSON.stringify(relatorio, null, 2));
```

Nesse exemplo, o manifesto não contém
execuções planejadas.

Os quatro indicadores percentuais retornam null.

A aprovação é positiva na ausência de outras
inconsistências.

A função não realiza leitura de arquivos físicos.

Para analisar diretamente um arquivo JSONL,
pode ser utilizada a função assíncrona:

```javascript
import { readFile } from "node:fs/promises";

import { gerarRelatorioArquivoReconciliacao } from "./src/modules/monitoring/refund-reconciliation.report.js";

const manifesto = JSON.parse(
  await readFile(
    "./tests/fixtures/refund-reconciliation.scheduled-executions.json",
    "utf8",
  ),
);

const relatorio = await gerarRelatorioArquivoReconciliacao(
  "./logs-vazios.jsonl",
  manifesto,
  {
    referencia: "2026-11-26T20:45:00.000Z",
  },
);

console.log(JSON.stringify(relatorio, null, 2));
```

O arquivo de logs informado deve existir.

A função retorna uma Promise contendo
o relatório consolidado.

Erros de leitura e validação devem ser tratados
pelo módulo consumidor.

### 23.27. Compatibilidade da interface

Os dois modos anteriores permanecem disponíveis
sem necessidade de utilizar as novas opções.

A presença de um manifesto não ativa
automaticamente o modo operacional.

A análise operacional possui identificação
e contrato próprios.

Consumidores existentes devem continuar utilizando
o modo de análise correspondente ao contrato
que já conhecem.

A interpretação dos argumentos tornou-se
mais restritiva nesta etapa.

Argumentos posicionais excedentes e opções
desconhecidas são rejeitados explicitamente.

Essa validação evita que parâmetros incorretos
sejam ignorados silenciosamente.

A interface de análise permanece independente
do comando de execução financeira da reconciliação.

A geração do relatório não exige habilitar
ENABLE_REFUND_RECONCILIATION.

### 23.28. Determinismo do relatório

A geração do relatório operacional utiliza
a referência temporal informada pelo consumidor.

Para o mesmo conteúdo JSONL, o mesmo manifesto,
a mesma referência temporal e a mesma versão
da implementação, os resultados são reproduzíveis.

O relatório consolidado não adiciona timestamps
variáveis de geração.

Os indicadores percentuais são calculados
a partir dos contadores da análise recebida.

Os agrupamentos diagnósticos são construídos
a partir dos problemas identificados.

A geração do relatório não utiliza identificadores
aleatórios nem consultas a serviços externos.

A reprodução dos resultados depende da preservação
dos dados utilizados na análise.

Alterações no conteúdo dos logs, no manifesto
ou na referência temporal podem produzir
resultados diferentes.

Os modos anteriores da interface de análise
preservam seus respectivos timestamps de geração.

A garantia de determinismo descrita nesta seção
refere-se ao relatório operacional consolidado.

### 23.29. Imutabilidade da análise original

O módulo de relatório não modifica diretamente
o resultado da análise operacional recebida.

A propriedade analise é construída utilizando
uma cópia independente da estrutura original.

A implementação utiliza o mecanismo nativo
structuredClone do JavaScript.

Essa estratégia evita o compartilhamento
das referências internas entre a análise original
e a análise preservada no relatório.

Alterações posteriores realizadas na análise
original não devem modificar a cópia consolidada.

Da mesma forma, alterações realizadas na cópia
consolidada não devem modificar a análise original.

O relatório retornado não é congelado.

O consumidor continua responsável por preservar
a integridade das informações após a geração.

A estrutura recebida deve ser compatível
com o mecanismo structuredClone.

Valores adicionais incompatíveis com esse mecanismo
podem provocar falhas durante a consolidação.

### 23.30. Preservação das informações operacionais

A consolidação não substitui os resultados
detalhados dos analisadores existentes.

Os seguintes sub-relatórios permanecem disponíveis:

- analise.operacional.integridade
- analise.operacional.completude
- analise.operacional.temporal
- analise.operacional.prazos

Também são preservados:

- Indicadores operacionais originais.
- Referência temporal utilizada.
- Quantidade de registros recebidos.
- Quantidade de registros observados.
- Quantidade de registros futuros.
- Classificações individuais.
- Diagnósticos individuais.
- Detalhes associados aos diagnósticos.
- Resultado integrado de aprovação.
- Contadores de extração JSONL.

A consolidação facilita a interpretação
dos resultados sem descartar os detalhes
necessários para investigações posteriores.

O relatório não modifica as classificações
produzidas pelos analisadores existentes.

A propriedade aprovado representa o resultado
integrado da análise operacional de logs.

### 23.31. Segurança e isolamento financeiro

A geração do relatório operacional é uma
funcionalidade exclusivamente analítica.

O módulo de relatório não realiza:

- Consultas ao Mercado Pago.
- Criação de pagamentos.
- Cancelamento de pagamentos.
- Solicitação de reembolsos.
- Alterações de estados financeiros.
- Consultas ao banco de dados.
- Alterações no banco de dados.
- Aquisição de bloqueios de reconciliação.
- Execução financeira da reconciliação.
- Agendamento automático de execuções.
- Envio automático de notificações.

A interface de análise utiliza arquivos de logs
e manifestos como fontes de informação.

Os arquivos utilizados como entrada não são
modificados pelo analisador.

O relatório é disponibilizado ao consumidor
ou à saída padrão da interface de linha de comando.

A funcionalidade não exige autorização
para execução financeira.

Durante testes e análises operacionais,
a configuração deve permanecer:

```env
ENABLE_REFUND_RECONCILIATION=false
```

O comando de análise de logs não deve ser
confundido com o comando de execução financeira.

A validação do relatório não exige executar
o comando reconcile:refunds.

### 23.32. Limitações da implementação

O relatório consolidado depende da qualidade
e da disponibilidade dos dados recebidos.

As principais limitações são:

- Não verifica a autenticidade criptográfica dos logs.
- Não comprova a origem independente do manifesto.
- Não verifica diretamente os estados financeiros.
- Não consulta fontes externas para confirmar eventos.
- Não recupera automaticamente registros ausentes.
- Não corrige registros inconsistentes.
- Não corrige timestamps inválidos.
- Não elimina automaticamente registros duplicados.
- Não executa novas tentativas de reconciliação.
- Não realiza persistência automática dos relatórios.
- Não disponibiliza um endpoint HTTP próprio.
- Não implementa um painel administrativo.
- Não implementa um serviço de monitoramento contínuo.
- Não implementa um agendador de execuções.
- Não implementa notificações externas.

A validação estrutural do relatório não substitui
a validação de domínio realizada pelos analisadores.

Os resultados são limitados às informações
disponibilizadas no manifesto e nos registros.

Uma análise retrospectiva utiliza os timestamps
presentes nos registros para determinar quais
informações pertencem à referência considerada.

A implementação não possui um mecanismo independente
de comprovação do momento real de ingestão dos logs.

Registros com timestamps inválidos não podem ser
posicionados temporalmente com segurança.

Esses registros permanecem sujeitos às regras
de diagnóstico dos analisadores existentes.

A leitura de arquivos físicos utiliza o conteúdo
integral do arquivo em memória.

A implementação atual não realiza processamento
incremental de arquivos JSONL por streaming.

A capacidade de processamento depende dos recursos
disponíveis no ambiente de execução.

### 23.33. Limitações dos indicadores e da aprovação

Os indicadores percentuais representam
características operacionais das execuções
planejadas no manifesto.

Eles não representam indicadores financeiros.

A taxa de evidência terminal não comprova
que os reembolsos foram concluídos com sucesso.

A taxa de pontualidade considera somente
as execuções classificadas como ON_TIME ou LATE.

As taxas de evidência terminal, execuções
problemáticas e vencimento utilizam todas
as execuções planejadas como denominador.

Execuções futuras também participam
desse denominador.

O total de execuções problemáticas não representa
a quantidade total de inconsistências detectadas.

Problemas de integridade e completude podem existir
sem alterar a classificação temporal individual
de uma execução.

A quantidade de diagnósticos representa ocorrências,
e não necessariamente falhas independentes.

O relatório pode ser aprovado quando existem
somente execuções futuras ou pendentes,
desde que não existam outras inconsistências.

Um manifesto vazio também pode produzir
um relatório aprovado.

Um evento terminal de falha financeira pode
ser estruturalmente consistente e pontual.

Portanto, a aprovação operacional não garante
a conclusão financeira bem-sucedida da execução.

Os consumidores devem interpretar os indicadores
em conjunto com os diagnósticos e os detalhes
da análise operacional.

### 23.34. Responsabilidades dos consumidores

Os consumidores do relatório devem:

- Validar a versão do contrato recebido.
- Identificar o tipo de relatório pela propriedade event.
- Preservar a referência temporal da análise.
- Diferenciar valores null de valores iguais a zero.
- Interpretar corretamente os códigos de saída.
- Considerar o resultado integrado de aprovação.
- Consultar os diagnósticos quando necessário.
- Preservar os detalhes relevantes para auditoria.
- Proteger os arquivos de logs utilizados.
- Proteger os manifestos de execuções planejadas.
- Controlar o acesso aos relatórios produzidos.

O relatório não implementa mecanismos próprios
de autenticação ou autorização de consumidores.

Esses mecanismos devem ser considerados
em futuras integrações com aplicações externas.

A geração do relatório não realiza automaticamente
anonimização ou remoção de informações sensíveis
presentes na análise original.

A disponibilização externa dos relatórios
deve considerar os requisitos de segurança
e proteção das informações operacionais.

### 23.35. Testes automatizados

A funcionalidade possui testes automatizados
unitários e de integração.

Os arquivos diretamente relacionados
ao relatório consolidado são:

- tests/refund-reconciliation.report.test.js
- tests/analyze-refund-logs.script.test.js
- tests/analyze-refund-logs.integration.test.js

Os testes do módulo de relatório verificam:

- Disponibilidade das funções públicas.
- Estrutura do contrato consolidado.
- Versionamento do relatório.
- Identificação do relatório.
- Preservação da aprovação integrada.
- Consolidação dos oito estados operacionais.
- Cálculo dos contadores agregados.
- Cálculo dos indicadores percentuais.
- Arredondamento dos percentuais.
- Tratamento de denominadores iguais a zero.
- Agrupamento dos diagnósticos.
- Validação estrutural.
- Consistência entre contadores e resultados.
- Rejeição de estruturas incompatíveis.
- Imutabilidade da análise original.
- Independência das referências internas.
- Determinismo dos resultados.
- Integração com conteúdo JSONL.
- Integração com arquivos físicos.

Os testes unitários da interface verificam:

- Preservação dos modos anteriores.
- Interpretação dos argumentos posicionais.
- Interpretação das opções operacionais.
- Validação da referência temporal.
- Rejeição de opções desconhecidas.
- Rejeição de opções duplicadas.
- Rejeição de argumentos excedentes.
- Seleção do modo de análise.
- Encaminhamento dos parâmetros.
- Serialização dos resultados.
- Tratamento de erros.
- Códigos de saída.

Os testes de integração executam a interface
por meio de processos Node.js independentes.

Esses testes verificam o comportamento
do ponto de entrada real da interface.

São considerados cenários de aprovação,
reprovação, erros de processamento,
compatibilidade, determinismo e preservação
dos arquivos utilizados.

### 23.36. Cobertura adicionada

A implementação acrescentou testes permanentes
ao módulo de relatório e à interface de análise.

| Grupo                       | Testes anteriores | Novos testes | Total |
| --------------------------- | ----------------: | -----------: | ----: |
| Relatório consolidado       |                 0 |          116 |   116 |
| Testes unitários da CLI     |                11 |           81 |    92 |
| Testes de integração da CLI |                 0 |           30 |    30 |
| Total                       |                11 |          227 |   238 |

Os três arquivos diretamente relacionados
à funcionalidade totalizam 238 testes.

Foram adicionados 227 testes permanentes
em relação à etapa anterior.

Os testes exploratórios utilizados durante
o desenvolvimento não são contabilizados
como testes permanentes adicionais.

A cobertura automatizada verifica os contratos
e cenários implementados nesta etapa.

A quantidade de testes não representa
uma garantia de cobertura exaustiva de todos
os comportamentos possíveis.

### 23.37. Execução dos testes

Os testes específicos do relatório consolidado
podem ser executados com:

```bash
npx vitest run tests/refund-reconciliation.report.test.js --reporter=verbose
```

Os testes unitários da interface podem ser
executados com:

```bash
npx vitest run tests/analyze-refund-logs.script.test.js --reporter=verbose
```

Os testes de integração da interface podem
ser executados com:

```bash
npx vitest run tests/analyze-refund-logs.integration.test.js --reporter=verbose
```

A execução conjunta dos três arquivos
pode ser realizada com:

```bash
npx vitest run tests/refund-reconciliation.report.test.js tests/analyze-refund-logs.script.test.js tests/analyze-refund-logs.integration.test.js --reporter=dot
```

A regressão geral do projeto pode ser executada
com:

```bash
npm test -- --reporter=dot
```

Os testes utilizam registros simulados,
manifestos controlados e arquivos temporários.

Os testes de integração da interface utilizam
processos Node.js independentes com a autorização
de reconciliação financeira desativada.

Os arquivos temporários utilizados pelos testes
são removidos pelos mecanismos de limpeza
implementados nas respectivas suítes.

Não é necessário executar reconciliações reais
para validar o relatório operacional.

### 23.38. Resultados da regressão consolidada

A implementação do relatório consolidado
foi submetida à validação de sintaxe,
aos testes específicos da funcionalidade
e à regressão geral do backend.

#### Validação de sintaxe

Foram validados os cinco arquivos JavaScript
diretamente envolvidos na implementação:

- src/modules/monitoring/refund-reconciliation.report.js
- scripts/analyze-refund-logs.js
- tests/refund-reconciliation.report.test.js
- tests/analyze-refund-logs.script.test.js
- tests/analyze-refund-logs.integration.test.js

Todos os arquivos foram aprovados
na validação de sintaxe do Node.js.

#### Resultados dos testes específicos

| Grupo                       | Testes executados | Testes aprovados |
| --------------------------- | ----------------: | ---------------: |
| Relatório consolidado       |               116 |              116 |
| Testes unitários da CLI     |                92 |               92 |
| Testes de integração da CLI |                30 |               30 |
| Total                       |               238 |              238 |

Os três arquivos específicos foram aprovados.

A execução retornou código de saída 0.

#### Resultados da regressão geral

A regressão geral foi executada utilizando
o reporter JSON do Vitest.

Essa estratégia permitiu confirmar os contadores
diretamente a partir do resultado estruturado
da execução dos testes.

| Indicador                           | Resultado |
| ----------------------------------- | --------: |
| Total de testes executados          |      1124 |
| Total de testes aprovados           |      1124 |
| Total de testes reprovados          |         0 |
| Total de testes pendentes           |         0 |
| Total de testes TODO                |         0 |
| Arquivos de testes executados       |        43 |
| Arquivos de testes aprovados        |        43 |
| Suítes contabilizadas pelo reporter |       172 |
| Percentual de aprovação             |      100% |
| Código de saída                     |         0 |

A propriedade success do relatório JSON
apresentou valor true.

#### Evolução da cobertura automatizada

A etapa anterior possuía 897 testes permanentes
distribuídos em 41 arquivos de testes.

Após a implementação do relatório consolidado,
o projeto passou a possuir 1124 testes permanentes
distribuídos em 43 arquivos de testes.

| Indicador          | Etapa anterior | Etapa atual | Evolução |
| ------------------ | -------------: | ----------: | -------: |
| Testes permanentes |            897 |        1124 |      227 |
| Arquivos de testes |             41 |          43 |        2 |

O crescimento quantitativo dos testes permanentes
foi de aproximadamente 25,31%.

A quantidade de testes não representa
uma medição percentual de cobertura de código.

#### Preservação do ambiente operacional

Durante a validação da funcionalidade,
a autorização de reconciliação financeira
permaneceu desativada.

A regressão não exigiu a execução financeira
real da reconciliação.

O relatório temporário de resultados do Vitest
foi gerado fora do repositório.

Após a confirmação dos resultados,
o arquivo temporário foi removido.

A implementação não introduziu novas dependências,
migrações de banco de dados ou alterações
no contrato de execução financeira.

A regressão consolidada foi aprovada,
sem falhas nos testes automatizados executados.

---

## 24. Persistência e exportação dos relatórios operacionais

### 24.1. Objetivo

A exportação dos relatórios operacionais permite
persistir localmente os resultados produzidos pelo
monitoramento consolidado das execuções de reconciliação.

A funcionalidade possibilita:

- Preservar evidências operacionais.
- Armazenar relatórios para consultas posteriores.
- Comparar resultados de diferentes períodos.
- Apoiar auditorias operacionais.
- Investigar inconsistências identificadas.
- Integrar relatórios com ferramentas externas.
- Preservar diagnósticos de relatórios reprovados.

A exportação não executa operações financeiras
e não modifica os registros de pagamentos,
estornos ou inscrições.

### 24.2. Arquitetura da funcionalidade

A funcionalidade foi implementada no módulo:

`src/modules/monitoring/refund-reconciliation.export.js`

O módulo possui responsabilidade exclusiva
pela validação, serialização e persistência
local dos relatórios operacionais.

O fluxo de processamento é composto por:

1. Leitura dos registros operacionais.
2. Leitura do manifesto de execuções.
3. Análise consolidada dos registros.
4. Geração do relatório operacional.
5. Validação do relatório.
6. Validação do caminho de exportação.
7. Serialização do conteúdo.
8. Criação exclusiva do arquivo.
9. Gravação e fechamento do arquivo.
10. Publicação do relatório pela CLI.

A exportação permanece opcional.

O comportamento dos modos anteriores
de análise de logs foi preservado.

### 24.3. Interface pública do exportador

O módulo disponibiliza a função assíncrona:

```javascript
exportarRelatorioOperacionalReconciliacao(relatorio, caminho);
```

Parâmetros:

| Parâmetro | Tipo   | Descrição                          |
| --------- | ------ | ---------------------------------- |
| relatorio | object | Relatório operacional consolidado  |
| caminho   | string | Caminho do arquivo JSON de destino |

A função retorna uma Promise contendo
os metadados da exportação realizada.

Exemplo de utilização:

```javascript
import { exportarRelatorioOperacionalReconciliacao } from "./src/modules/monitoring/refund-reconciliation.export.js";

const resultado = await exportarRelatorioOperacionalReconciliacao(
  relatorio,
  "./reports/refund-reconciliation/relatorio.json",
);
```

O diretório de destino deve existir previamente.

### 24.4. Contrato de retorno

Após uma exportação bem-sucedida,
a função retorna um objeto com os campos:

| Campo         | Tipo   | Descrição                          |
| ------------- | ------ | ---------------------------------- |
| caminho       | string | Caminho absoluto do arquivo        |
| bytesEscritos | number | Quantidade de bytes UTF-8 gravados |

O retorno não contém informações financeiras
adicionais nem modifica o relatório original.

A quantidade de bytes é calculada utilizando
a codificação UTF-8.

O resultado representa a conclusão da gravação
e do fechamento do arquivo pelo Node.js.

Não representa uma garantia de persistência
física em disco após falha do sistema operacional.

### 24.5. Preservação do contrato operacional

A exportação mantém o contrato do relatório
consolidado definido na seção anterior.

Os oito campos obrigatórios são:

| Campo         | Tipo    |
| ------------- | ------- |
| schemaVersion | number  |
| event         | string  |
| referencia    | string  |
| aprovado      | boolean |
| resumo        | object  |
| indicadores   | object  |
| diagnosticos  | object  |
| analise       | object  |

A versão do contrato permanece igual a 1.

O identificador do evento permanece:

```text
REFUND_RECONCILIATION_OPERATIONAL_REPORT
```

A exportação não introduz um novo timestamp
nem modifica a referência temporal utilizada
na geração do relatório.

### 24.6. Validação estrutural do relatório

Antes de iniciar operações de escrita,
o exportador valida:

- Existência de um objeto de relatório.
- Compatibilidade da versão do contrato.
- Identificador do evento operacional.
- Referência temporal válida.
- Tipo booleano do campo aprovado.
- Existência do objeto resumo.
- Existência do objeto indicadores.
- Existência do objeto diagnosticos.
- Existência do objeto analise.

Os campos estruturais obrigatórios
não podem ser nulos ou arrays.

A validação realizada pelo exportador
é estrutural.

O módulo não recalcula indicadores,
não reprocessa os registros operacionais
e não substitui as validações de domínio
do gerador do relatório consolidado.

### 24.7. Validação temporal

A referência temporal deve utilizar
o formato ISO 8601 UTC canônico,
com precisão de milissegundos.

Exemplo:

```text
2026-11-26T20:45:00.000Z
```

A validação verifica o formato,
a existência da data e sua representação
canônica em UTC.

Referências inválidas são rejeitadas
antes da criação do arquivo.

### 24.8. Formato de serialização

O relatório é persistido utilizando JSON.

Características da serialização:

- Codificação UTF-8.
- Ausência de BOM.
- Indentação de dois espaços.
- Quebra de linha ao final do conteúdo.
- Preservação dos campos serializáveis.
- Preservação da referência temporal.
- Ausência de timestamp adicional.
- Ausência de alterações no relatório original.

A serialização utiliza os recursos nativos
do JavaScript e do Node.js.

Não foram introduzidas dependências externas.

### 24.9. Valores incompatíveis com JSON

O exportador rejeita valores incompatíveis
identificados durante a serialização.

Entre os valores rejeitados estão:

- undefined.
- Funções.
- Valores Symbol.
- Valores BigInt.
- NaN.
- Infinity.
- -Infinity.
- Referências circulares.

A validação ocorre antes da abertura
do arquivo de destino.

Após a serialização, a estrutura resultante
é novamente validada.

O contrato é destinado a relatórios
operacionais compostos por dados JSON.

Objetos JavaScript arbitrários, propriedades
não enumeráveis, chaves Symbol e objetos
com comportamento personalizado de serialização
não possuem garantia de preservação integral.

### 24.10. Determinismo da exportação

Relatórios com conteúdo e ordem de propriedades
idênticos produzem arquivos com conteúdo
JSON equivalente byte a byte.

A exportação não adiciona informações
dependentes do horário de gravação.

A escolha de um caminho de destino diferente
não modifica o conteúdo do relatório.

A funcionalidade não implementa ordenação
canônica de propriedades JSON.

### 24.11. Validação dos caminhos de destino

O caminho de exportação deve ser uma string
não vazia e possuir extensão JSON.

São aceitos:

- Caminhos absolutos.
- Caminhos relativos.
- Caminhos com espaços.
- Caminhos com caracteres Unicode.
- Extensões .json, .JSON e variações de caixa.
- Caminhos em diretórios previamente existentes.

São rejeitados:

- Caminhos ausentes.
- Valores nulos.
- Valores de tipos incompatíveis.
- Strings vazias.
- Strings compostas somente por espaços.
- Caminhos contendo caractere nulo.
- Caminhos sem extensão JSON.

O caminho é convertido para sua representação
absoluta antes da abertura do arquivo.

### 24.12. Resolução de caminhos relativos

Os caminhos relativos são resolvidos
a partir do diretório de trabalho
do processo Node.js.

Os testes automatizados verificam
explicitamente a utilização de caminhos
não absolutos.

No ambiente Windows, os diretórios
temporários dos testes unitários são criados
na mesma unidade do projeto.

Essa estratégia evita que caminhos entre
unidades diferentes sejam incorretamente
considerados caminhos relativos.

Os testes de integração também verificam
a resolução de caminhos relativos utilizando
o diretório de trabalho do subprocesso.

### 24.13. Diretórios de destino

O exportador não cria automaticamente
diretórios de destino.

Caso o diretório pai não exista,
a operação retorna erro.

Essa decisão evita a criação involuntária
de estruturas de armazenamento.

O operador deve preparar previamente
um diretório apropriado e confiável.

### 24.14. Criação exclusiva de arquivos

O arquivo de destino é aberto utilizando
o modo exclusivo de criação do Node.js.

```javascript
open(caminhoAbsoluto, "wx", 0o600);
```

O modo wx impede a abertura para escrita
de um arquivo que já exista no destino.

Caso o arquivo exista, a operação é rejeitada.

A criação exclusiva evita a necessidade
de uma verificação separada de existência
antes da abertura do arquivo.

### 24.15. Prevenção de sobrescrita

A funcionalidade não sobrescreve
arquivos existentes.

Essa proteção também se aplica
a arquivos existentes sem conteúdo.

Quando o sistema operacional retorna EEXIST,
o exportador disponibiliza uma mensagem
indicando que o arquivo já existe.

O erro original permanece disponível
na propriedade cause.

A exportação não oferece uma opção
para forçar a sobrescrita.

### 24.16. Preservação dos arquivos de entrada

Os arquivos utilizados na análise operacional
devem permanecer inalterados.

O exportador impede a sobrescrita
de um manifesto JSON existente.

Arquivos JSONL não são aceitos
como destinos de exportação.

Arquivos JSON existentes utilizados
como entrada também são protegidos
pela criação exclusiva.

Os testes de integração verificam
a preservação dos arquivos originais.

### 24.17. Exportações concorrentes

A criação exclusiva permite que múltiplas
tentativas de exportação utilizem
o mesmo caminho sem sobrescrita.

Quando várias operações válidas disputam
um destino inicialmente inexistente,
somente uma operação deve obter
a criação exclusiva do arquivo.

As demais operações recebem erro
de existência do destino.

Os testes verificam:

- Duas exportações simultâneas.
- Dez exportações simultâneas.
- Cinquenta exportações simultâneas.
- Relatórios diferentes disputando o mesmo destino.
- Exportações para destinos independentes.
- Caminhos equivalentes disputando o mesmo destino.

A proteção está relacionada à criação
exclusiva do arquivo no sistema de arquivos.

Não representa um mecanismo de bloqueio
distribuído de operações financeiras.

### 24.18. Links e caminhos equivalentes

A funcionalidade foi submetida a testes
envolvendo caminhos equivalentes
e links do sistema de arquivos.

Foram considerados:

- Caminhos absolutos e relativos equivalentes.
- Segmentos de caminho representados por ponto.
- Segmentos de caminho representados por dois pontos.
- Links físicos para arquivos existentes.
- Links simbólicos para arquivos existentes.
- Links simbólicos sem destino existente.

Os testes de links simbólicos dependem
das permissões do sistema operacional.

A validação completa desses cenários
deve ser realizada em ambiente compatível.

A funcionalidade não implementa isolamento
de caminhos em um diretório obrigatório.

### 24.19. Permissões dos arquivos

A criação do arquivo solicita o modo 0o600.

Em sistemas compatíveis com permissões POSIX,
esse modo restringe o acesso ao proprietário,
considerando as características do sistema
de arquivos e a configuração do ambiente.

No Windows, esse modo não substitui
a configuração das listas de controle
de acesso do sistema de arquivos.

O operador é responsável por garantir
que o diretório de exportação possua
permissões adequadas.

### 24.20. Tratamento de falhas de abertura

Falhas durante a abertura do arquivo
interrompem a exportação.

Entre os cenários considerados estão:

| Código | Descrição                        |
| ------ | -------------------------------- |
| EEXIST | Destino existente                |
| ENOENT | Caminho ou diretório inexistente |
| EACCES | Acesso negado                    |
| EPERM  | Operação não permitida           |

Quando a abertura falha, o exportador
não tenta remover o arquivo de destino.

Essa estratégia evita a remoção indevida
de arquivos que não foram criados
pela operação atual.

### 24.21. Tratamento de falhas de gravação

Após a criação exclusiva do arquivo,
a funcionalidade realiza a gravação
do conteúdo serializado.

Caso ocorra uma falha durante a gravação,
o exportador tenta fechar o arquivo
e remover o destino criado.

Quando a limpeza é bem-sucedida,
o erro original é propagado.

Entre as falhas simuladas nos testes estão:

- Falha de escrita.
- Falta de espaço em disco.
- Falha de entrada e saída.
- Falha de fechamento do arquivo.
- Falha durante a remoção do arquivo.

### 24.22. Tratamento de falhas múltiplas

Caso uma falha de gravação ou fechamento
seja acompanhada por falhas adicionais
durante a limpeza, o exportador utiliza
AggregateError.

O erro agregado preserva os erros
identificados durante a operação.

Essa estratégia evita ocultar falhas
secundárias relacionadas ao fechamento
ou à remoção do arquivo.

Uma falha de limpeza pode resultar
na permanência de um arquivo incompleto.

### 24.23. Limitações de atomicidade e durabilidade

A implementação utiliza gravação direta
em um arquivo criado exclusivamente.

A funcionalidade não implementa:

- Publicação atômica por arquivo temporário.
- Sincronização física obrigatória com fsync.
- Recuperação automática de arquivos parciais.
- Garantia de durabilidade após queda de energia.
- Controle de concorrência distribuído.

Uma interrupção abrupta do processo
pode deixar um arquivo incompleto.

A limpeza implementada depende da possibilidade
de tratamento da falha pelo processo.

A existência do arquivo não deve ser utilizada
isoladamente como prova de conclusão
bem-sucedida da exportação.

### 24.24. Requisitos de segurança do diretório

A exportação deve utilizar diretórios
controlados e confiáveis.

A implementação não foi projetada
para receber caminhos arbitrários
de usuários externos não confiáveis.

Não existe confinamento obrigatório
em um diretório raiz de armazenamento.

A resolução de caminhos não impede
todas as formas de redirecionamento
por links em diretórios intermediários.

A limpeza de arquivos após falhas
utiliza o caminho do destino.

Em diretórios manipulados simultaneamente
por terceiros, essa estratégia pode
apresentar condições de corrida relacionadas
à substituição do caminho.

Por esse motivo, o acesso ao diretório
deve ser restrito a processos autorizados.

### 24.25. Integração com a CLI

A funcionalidade foi integrada ao script:

`scripts/analyze-refund-logs.js`

A exportação é habilitada explicitamente
pela opção:

```text
--output <caminho>
```

A opção somente é aceita
no modo operacional.

Os modos simples e com manifesto
sem análise operacional permanecem
sem suporte à exportação.

### 24.26. Argumentos da CLI operacional

A CLI utiliza os seguintes argumentos:

| Argumento     | Obrigatório | Descrição                    |
| ------------- | ----------- | ---------------------------- |
| logs          | Sim         | Arquivo de registros JSONL   |
| manifesto     | Sim         | Manifesto de execuções       |
| --operational | Sim         | Habilita análise operacional |
| --reference   | Sim         | Referência temporal UTC      |
| --output      | Não         | Destino JSON da exportação   |

As opções podem ser informadas
em diferentes posições na linha de comando.

Os argumentos posicionais mantêm
a ordem de logs e manifesto.

Caminhos contendo espaços devem
ser informados entre aspas.

Opções duplicadas são rejeitadas.

A opção --output exige um valor válido
e não aceita a forma --output=valor.

Caminhos relativos iniciados por hífen
devem utilizar um prefixo de caminho,
como ./, para evitar interpretação
como opção da CLI.

### 24.27. Exemplo de exportação operacional

Preparação do diretório local:

```powershell
New-Item -ItemType Directory `
  -Path .\reports\refund-reconciliation `
  -Force
```

Exemplo de execução:

```powershell
node .\scripts\analyze-refund-logs.js `
  ".\logs\reconciliacao.jsonl" `
  ".\manifesto.json" `
  --operational `
  --reference "2026-11-26T20:45:00.000Z" `
  --output ".\reports\refund-reconciliation\relatorio.json"
```

Os caminhos dos arquivos de entrada
são exemplos e devem ser substituídos
pelos caminhos reais dos registros
e do manifesto operacional.

O comando realiza somente análise
e exportação local de informações.

### 24.28. Utilização pelo script npm

A exportação também pode ser utilizada
pelo script npm existente.

```powershell
npm run --silent analyze:refund-logs -- `
  ".\logs\reconciliacao.jsonl" `
  ".\manifesto.json" `
  --operational `
  --reference "2026-11-26T20:45:00.000Z" `
  --output ".\reports\refund-reconciliation\relatorio.json"
```

O parâmetro --silent evita mensagens
adicionais do npm na saída padrão.

A execução direta pelo Node.js também
permite obter a saída JSON da CLI.

### 24.29. Códigos de saída

A integração preserva os códigos
de saída da análise operacional.

| Código | Descrição                                                     |
| ------ | ------------------------------------------------------------- |
| 0      | Relatório aprovado e exportação concluída, quando solicitada  |
| 1      | Relatório reprovado e exportação concluída, quando solicitada |
| 2      | Falha de argumentos, análise ou exportação                    |

Quando a exportação não é solicitada,
os códigos anteriores são preservados.

Uma falha de exportação possui prioridade
sobre o resultado de aprovação do relatório.

Um relatório reprovado cuja exportação
falhe retorna código 2.

### 24.30. Exportação de relatórios reprovados

Relatórios operacionais reprovados
também podem ser exportados.

A funcionalidade preserva:

- Indicadores operacionais.
- Diagnósticos identificados.
- Inconsistências dos registros.
- Resultados da análise.
- Campo aprovado igual a false.

Essa característica permite armazenar
e investigar evidências de falhas.

A exportação bem-sucedida de um relatório
reprovado retorna código 1 pela CLI.

A aprovação operacional não representa
confirmação de sucesso financeiro.

### 24.31. Saída padrão e saída de erros

Quando a exportação é solicitada,
a CLI aguarda a conclusão da operação
antes de publicar o relatório.

Após uma exportação bem-sucedida,
o conteúdo JSON é publicado na saída padrão.

Os metadados internos da exportação
não são adicionados ao relatório.

Quando ocorre uma falha de exportação,
a CLI registra uma mensagem na saída de erros
e retorna código 2.

Nesse cenário, o relatório não é publicado
na saída padrão.

### 24.32. Compatibilidade com os modos anteriores

A opção de exportação é facultativa.

Sem a opção --output:

- Nenhum arquivo de relatório é criado.
- O contrato operacional permanece inalterado.
- Os códigos de saída permanecem inalterados.
- Os modos anteriores continuam disponíveis.

A implementação não altera o contrato
de execução financeira da reconciliação.

### 24.33. Proteção dos relatórios no Git

O diretório recomendado para armazenamento
local dos relatórios é:

```text
reports/refund-reconciliation/
```

A seguinte regra foi adicionada ao .gitignore:

```gitignore
/reports/refund-reconciliation/
```

Essa configuração evita a inclusão
automática de novos relatórios locais
desse diretório no versionamento.

A regra não protege automaticamente
arquivos exportados para outros locais.

Também não remove arquivos anteriormente
versionados nem impede inclusões forçadas.

Relatórios operacionais devem ser tratados
como informações potencialmente sensíveis.

### 24.34. Testes automatizados do exportador

Os testes permanentes foram adicionados em:

`tests/refund-reconciliation.export.test.js`

Os cenários contemplam:

- Contrato público do exportador.
- Validação estrutural do relatório.
- Validação temporal.
- Serialização JSON.
- Codificação UTF-8.
- Preservação do relatório original.
- Validação de caminhos.
- Prevenção de sobrescrita.
- Preservação dos arquivos existentes.
- Concorrência.
- Caminhos equivalentes.
- Links do sistema de arquivos.
- Permissões de arquivos.

O arquivo possui 125 testes cadastrados.

No ambiente Windows utilizado,
122 testes foram aprovados
e três testes foram ignorados.

### 24.35. Testes de falhas simuladas

Os testes de falhas simuladas foram
organizados em um arquivo independente:

`tests/refund-reconciliation.export.failures.test.js`

A separação permite utilizar mocks
das operações do sistema de arquivos
sem interferir nos testes de integração real.

Os cenários verificam:

- Falhas durante a abertura.
- Falhas durante a gravação.
- Falhas durante o fechamento.
- Falhas durante a remoção.
- Preservação do erro original.
- Agregação de falhas múltiplas.
- Ausência de limpeza indevida.
- Ordem das operações.

O arquivo possui 47 testes automatizados.

Todos foram aprovados na regressão.

### 24.36. Testes unitários da CLI

O arquivo existente:

`tests/analyze-refund-logs.script.test.js`

recebeu 60 novos testes relacionados
à exportação operacional.

Foram verificados:

- Argumentos válidos.
- Argumentos inválidos.
- Integração com o exportador.
- Ordem de processamento.
- Códigos de saída.
- Falhas de exportação.
- Bloqueio de processamento indevido.
- Compatibilidade sem exportação.

O arquivo passou de 92 para 152 testes.

Todos os 152 testes foram aprovados.

### 24.37. Testes de integração real da CLI

O arquivo existente:

`tests/analyze-refund-logs.integration.test.js`

recebeu 24 novos testes de integração.

Os testes utilizam subprocessos Node.js
e arquivos temporários reais.

Foram verificados:

- Exportação de relatórios aprovados.
- Exportação de relatórios reprovados.
- Contrato JSON.
- Codificação UTF-8.
- Caminhos relativos e absolutos.
- Caminhos com espaços e Unicode.
- Preservação dos arquivos originais.
- Prevenção de sobrescrita.
- Argumentos inválidos.
- Falhas reais de leitura.
- Determinismo entre processos.

O arquivo passou de 30 para 54 testes.

Todos os 54 testes foram aprovados.

### 24.38. Limitações dos testes no Windows

Três testes foram ignorados
no ambiente de desenvolvimento.

Os cenários correspondem a:

- Link simbólico para arquivo existente.
- Link simbólico sem destino existente.
- Verificação de permissões POSIX.

Os testes de links simbólicos dependem
das permissões disponíveis no Windows.

A verificação de permissões POSIX
não se aplica diretamente ao Windows.

Esses testes permanecem cadastrados
para execução em ambientes compatíveis.

Os cenários ignorados não devem
ser contabilizados como aprovados.

### 24.39. Consolidação dos testes específicos

| Grupo                   | Cadastrados | Aprovados | Ignorados |
| ----------------------- | ----------: | --------: | --------: |
| Exportador operacional  |         125 |       122 |         3 |
| Falhas simuladas        |          47 |        47 |         0 |
| Relatório consolidado   |         116 |       116 |         0 |
| Testes unitários da CLI |         152 |       152 |         0 |
| Integração real da CLI  |          54 |        54 |         0 |
| Total                   |         494 |       491 |         3 |

Os cinco arquivos específicos foram aprovados.

Nenhum teste executado apresentou falha.

A execução retornou código de saída 0.

### 24.40. Evolução dos testes permanentes

A etapa anterior possuía 1124 testes
permanentes distribuídos em 43 arquivos.

Após a implementação da exportação,
o projeto passou a possuir 1380 testes
permanentes distribuídos em 45 arquivos.

| Indicador          | Anterior | Atual | Evolução |
| ------------------ | -------: | ----: | -------: |
| Testes cadastrados |     1124 |  1380 |      256 |
| Arquivos de testes |       43 |    45 |        2 |

O crescimento quantitativo dos testes
cadastrados foi de aproximadamente 22,78%.

A quantidade de testes não representa
uma medição percentual de cobertura
do código-fonte.

### 24.41. Resultados da regressão consolidada

A regressão geral foi executada após a conclusão
da implementação, dos testes automatizados,
da limpeza dos arquivos temporários
e da atualização da documentação.

A validação utilizou o reporter JSON do Vitest,
permitindo a confirmação estruturada
dos resultados da execução.

| Indicador                           | Resultado |
| ----------------------------------- | --------: |
| Testes cadastrados                  |      1380 |
| Testes aprovados                    |      1377 |
| Testes reprovados                   |         0 |
| Testes ignorados                    |         3 |
| Testes TODO                         |         0 |
| Arquivos de testes executados       |        45 |
| Arquivos de testes aprovados        |        45 |
| Arquivos de testes reprovados       |         0 |
| Suítes contabilizadas pelo reporter |       209 |
| Suítes aprovadas                    |       209 |
| Suítes reprovadas                   |         0 |
| Suítes pendentes                    |         0 |
| Código de saída                     |         0 |

A propriedade success do relatório JSON
apresentou valor true.

Todos os testes efetivamente executados
foram aprovados.

Os três testes ignorados correspondem
às limitações do ambiente Windows
documentadas na subseção 24.38.

A quantidade de suítes contabilizadas
pelo reporter não corresponde à quantidade
de arquivos de testes.

O relatório temporário do Vitest
foi armazenado fora do repositório
e removido após a coleta dos resultados.

A regressão consolidada foi aprovada
sem falhas nos testes executados.

### 24.42. Preservação do ambiente financeiro

Durante o desenvolvimento e a validação
da funcionalidade, a autorização de
reconciliação permaneceu desativada.

```env
ENABLE_REFUND_RECONCILIATION=false
```

A funcionalidade não exige:

- Execução financeira da reconciliação.
- Realização de pagamentos.
- Solicitação de estornos.
- Alteração de inscrições.
- Migrações de banco de dados.
- Instalação de novas dependências.
- Ativação de agendadores automáticos.

A validação automatizada não substitui
a homologação financeira real.

### 24.43. Recomendações operacionais

Recomenda-se utilizar diretórios
com acesso restrito e nomes de arquivos
distintos para cada exportação.

Antes de utilizar um relatório armazenado,
deve-se verificar:

- Conclusão bem-sucedida da exportação.
- Validade do conteúdo JSON.
- Compatibilidade da versão do contrato.
- Referência temporal do relatório.
- Resultado da análise operacional.
- Existência de diagnósticos relevantes.

Arquivos incompletos não devem ser
utilizados como evidências conclusivas.

A retenção, o backup, a distribuição
e a remoção dos relatórios devem seguir
as políticas operacionais da aplicação.

### 24.44. Estado da funcionalidade

A funcionalidade de exportação operacional
foi implementada com suporte à persistência
local de relatórios JSON.

A implementação contempla:

- Exportação explícita e opcional.
- Validação estrutural.
- Serialização UTF-8.
- Preservação do contrato operacional.
- Criação exclusiva de arquivos.
- Prevenção de sobrescrita.
- Tratamento de falhas.
- Integração com a CLI.
- Testes unitários.
- Testes de concorrência.
- Testes de falhas simuladas.
- Testes de integração real.

A exportação permanece independente
da execução financeira da reconciliação.

A funcionalidade não implementa
armazenamento remoto, retenção automática,
agendamento ou publicação atômica.

Essas capacidades não fazem parte
do escopo desta implementação.
