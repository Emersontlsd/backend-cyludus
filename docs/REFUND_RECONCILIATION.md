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

````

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
````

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
- A integração de agendamento ainda não está disponível
  pela CLI de análise de logs.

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
