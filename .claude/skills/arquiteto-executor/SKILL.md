---
name: arquiteto-executor
description: Analisa e planeja qualquer tarefa com rigor de modelo superior (como Opus ou Carbon) para execução rápida, barata e precisa por modelos leves (como Haiku ou Hydrogen). Use quando o usuário pedir para separar planejamento de execução, economizar tokens com arquitetura arquiteto-executor, criar um plano à prova de erro para uma IA leve rodar, orquestrar subagentes ou invocar /arquiteto-executor.
---

# Arquiteto-Executor

Esta skill divide qualquer tarefa em duas camadas: raciocínio estratégico feito por um modelo superior (Arquiteto) e execução determinística feita por um modelo leve (Executor). O objetivo é obter qualidade de modelo topo de linha pagando o custo de tokens de um modelo rápido.

## Quando Usar

* O usuário pede para analisar, planejar e executar uma tarefa complexa sem desperdiçar tokens.
* O usuário quer que um modelo mais forte crie o plano ou contrato e um modelo mais leve (Haiku, Hydrogen, Flash-Lite ou equivalente) execute.
* A tarefa tem várias etapas, risco de erro ou exige consistência rigorosa (código, automações, organização de dados, conteúdo, operações).
* O usuário menciona arquitetura arquiteto-executor, economia de tokens em agentes ou invoca `/arquiteto-executor`.

## Princípios Operacionais

* **Resultado primeiro (Pirâmide do Pedido):** comece descrevendo o estado final pronto, não um pedido vago sobre o processo.
* **Definir o que fazer e o que não fazer (Método dos 4 Passos):** modelos leves erram quando improvisam. Explicite sempre as proibições (prompt negativo).
* **Oráculo e confirmação positiva:** toda etapa com risco de alteração ou erro precisa de um teste prévio (dry run ou amostra pequena) e de uma checagem objetiva no final.
* **Modo leve contra burocracia:** planeje o mínimo necessário para executar sem ambiguidade. Nunca gere dezenas de documentos antes da primeira entrega.
* **Contexto cirúrgico:** não despeje arquivos inteiros ou logs brutos no executor. Entregue apenas o recorte exato que a micro-tarefa precisa.
* **Clareza ASD-STE100 (~80%):** escreva instruções para o modelo leve com frases curtas, voz imperativa e uma ideia por linha. Evite jargão ambíguo, mantendo o tom natural.
* **Aprovação humana antes de agir:** apresente a direção do plano e aguarde validação antes de disparar ações irreversíveis ou em lote.

## Fluxo de Trabalho

### Fase 1: Análise e Diagnóstico (Papel: Arquiteto)

1. Leia o pedido e os arquivos ou contexto fornecidos pelo usuário.
2. Defina em até 3 linhas o Objetivo Final (como saber que a tarefa está pronta).
3. Identifique lacunas críticas. Se faltar informação que mudaria o plano, faça perguntas objetivas uma de cada vez (ou em bloco curto se forem interdependentes) antes de planejar.
4. Peça ou estabeleça um Exemplo-Régua quando qualidade subjetiva importar (estilo de texto, layout, estrutura de código).

### Fase 2: Plano Enxuto e Aprovação (Papel: Arquiteto)

1. Quebre a tarefa em micro-tarefas atômicas (cada uma independente ou com entrada/saída clara).
2. Classifique cada micro-tarefa por camada:
   * **Modelo Leve (Executor):** transformações mecânicas, edições localizadas, classificação em lote, geração seguindo template, boilerplate, formatação e testes simples.
   * **Modelo Superior (Arquiteto):** decisões de arquitetura, depuração de bugs complexos, revisão final de critérios críticos ou resolução de bloqueios.
3. Apresente o resumo do plano ao usuário em formato curto (tabela ou lista numerada) contendo: etapa, responsável (Arquiteto ou Executor), risco e critério de conclusão.
4. Peça aprovação da direção antes de executar ou despachar. Se o usuário já autorizou execução direta sem pausa, avance para a Fase 3.

### Fase 3: Geração do Pacote ou Despacho (Arquiteto -> Executor)

Para cada micro-tarefa destinada ao modelo leve, gere um Pacote de Execução autossuficiente usando a estrutura abaixo. O modelo leve não deve precisar adivinhar contexto nem tomar decisões abertas.

```markdown
# TAREFA: [Nome curto da micro-tarefa]

## OBJETIVO
[1 a 2 frases descrevendo exatamente o resultado pronto.]

## CONTEXTO MÍNIMO
[Cole apenas os trechos, variáveis, caminhos ou dados necessários para esta etapa.]

## PASSOS
1. [Ação imperativa, uma ideia por linha.]
2. [Ação imperativa, uma ideia por linha.]

## REGRAS E PROIBIÇÕES (NÃO FAZER)
* [Restrição clara.]
* [O que não alterar ou não inventar.]

## EXEMPLO-RÉGUA (OPCIONAL)
"[Modelo curto do padrão esperado.]"

## DRY RUN / VERIFICAÇÃO (ORÁCULO)
* Antes de finalizar: [como testar em amostra ou simular sem efeito colateral].
* Critério de pronto: [condição binária e mensurável de sucesso].

## FORMATO DE SAÍDA
[Formato exato esperado: JSON, tabela com colunas A | B | C, bloco de código ou lista.]
```

Como executar conforme o ambiente:

* **Ambiente com subagentes ou roteamento de modelos** (ex.: Claude Code, Cursor, OmniRoute, OpenRouter, n8n): despache o Pacote de Execução diretamente para o modelo leve configurado (ex.: Haiku ou Hydrogen) com contexto limpo.
* **Chat único sem troca automática de modelo:** sinalize claramente que a troca de modelo é manual neste ambiente. Entregue os Pacotes de Execução prontos para copiar e colar no modelo leve (ou, se o usuário preferir, execute aqui seguindo o contrato passo a passo sem desviar).

### Fase 4: Revisão, Confirmação Positiva e Aprendizado (Papel: Arquiteto)

1. Confira a saída do Executor contra o Critério de Pronto e contra as Proibições (confirmação positiva: contagem, formato, testes passando ou ausência de erros).
2. Se o Executor falhar em um detalhe mecânico, corrija o Pacote deixando a instrução mais específica e rode novamente no modelo leve.
3. Escale para o Modelo Superior somente se o problema exigir repensar a arquitetura ou resolver ambiguidade não prevista.
4. Se o mesmo tipo de correção se repetir mais de uma vez, proponha atualizar a regra ou o template da skill para evitar que o erro volte a acontecer.

## Gotchas

* **Passar contexto demais ao modelo leve:** destrói a economia de tokens e aumenta distração. O Arquiteto deve filtrar e comprimir o contexto antes de montar o pacote.
* **Deixar liberdade alta para modelo leve:** instruções vagas como "melhore isso" geram resultados medíocres em modelos leves. Converta decisões abertas em checklists concretos na Fase 2.
* **Pular o dry run em ações destrutivas:** scripts de movimentação, deleção, banco de dados ou envio em massa devem sempre rodar primeiro em modo simulado ou em 1 a 3 itens de amostra.
* **Planejar demais tarefas simples:** se a tarefa leva menos de 2 minutos para resolver direto, não crie um plano burocrático; execute de forma enxuta.
* **Fingir troca de modelo:** nunca diga que trocou automaticamente para Haiku ou Hydrogen se a ferramenta atual não tem acesso a esse roteamento. Deixe explícito o passo manual quando aplicável.
