# Price history: guia para quem não é técnico

> Os prints usam **dados fictícios** (produtos e valores de exemplo). Nada aqui é de uma casa real.

## Para que serve

Mostra **quanto a casa realmente pagou** por cada produto nas compras do Tesco, e como esse preço mudou ao longo do tempo. Serve para perceber se o leite, o pão ou o queijo estão ficando mais caros e para conferir se o gasto bate com o recibo.

**Importante:** o preço que aparece no pedido (a tela *Purchases*) é só uma **estimativa**. O *Price history* usa apenas o que foi **pago de verdade**, e só entra aqui depois de alguém **confirmar a compra** com o recibo na mão.

**Quem vê:** só a gestão (Manager, Owner, Developer). A equipe comum e as contas de casa não veem esta tela.

**Onde fica:** menu lateral, grupo *Team & Management*, item **Price history**.

## 1. A lista de produtos

![Lista de produtos com último preço pago, média e variação](img/price-history/lista.jpg)

Cada linha é um produto **em uma embalagem específica**. Leite de 6 x 1L e leite de 12 x 1L aparecem como linhas diferentes, porque não dá para comparar preços de embalagens diferentes.

| Coluna | O que significa |
|---|---|
| **Product / Pack** | O produto e o tamanho da embalagem. |
| **Last paid** | Quanto foi pago **por embalagem** na compra mais recente. |
| **Average** | Média de tudo que foi pago por embalagem, dando mais peso às compras maiores. |
| **Change** | Quanto o último preço subiu (+) ou caiu (-) em relação à compra anterior. Se só houve uma compra, aparece **N/A** (não há com o que comparar). |
| **Purchases** | Quantas compras entram na conta. |

Exemplo do print: o Queijo (Cheese) de 1kg ficou **13,2% mais barato** na última compra; o Iogurte (Yogurts) ficou **18,4% mais caro**.

A caixa **Search product** filtra a lista pelo nome.

## 2. O gráfico de um produto

Clique em uma linha para ver a história daquele produto.

![Gráfico e tabela de um produto, e lista de compras recentes](img/price-history/detalhe.jpg)

- A **linha** mostra o preço por embalagem a cada compra: quanto mais alto o ponto, mais cara a compra.
- A **tabela** abaixo traz a data, a quantidade, o total pago e o preço por embalagem.
- Se duas compras acontecerem no mesmo dia, a lista avisa com **same day**, porque não dá para saber qual veio por último.

## 3. Registrar uma compra

Depois de fazer a compra no Tesco, e com o recibo (ou o e-mail do pedido) à mão, clique em **Record purchase**.

![Formulário de compra vazio](img/price-history/registrar-vazio.jpg)

Preencha:

1. **Date**: o dia em que a compra foi feita. Não pode ser no futuro.
2. **Receipt reference**: o número do recibo ou do pedido. Serve para **não registrar a mesma compra duas vezes**.
3. **Confirmed from**: de onde vem a confirmação. *Final receipt* (você tem o recibo final) ou *Buyer confirmation* (a pessoa que comprou confirma).
4. **Product**: escolha da lista. Se for um produto que não está na lista (um substituto, por exemplo), escolha *Other product* e escreva a descrição.
5. **Pack**: o tamanho da embalagem, por exemplo *6 x 1L*.
6. **Qty**: quantas embalagens.
7. **Price (€)**: o valor **total** daquela linha, como está no recibo (não o preço de uma unidade).
8. **Discount (€)**: o desconto daquela linha, se houver.
9. **Add line**: para mais produtos no mesmo recibo.
10. **Delivery fee** e **Document total**: a taxa de entrega e o total do recibo.

![Formulário preenchido](img/price-history/registrar-preenchido.jpg)

Enquanto você digita, o sistema mostra o **preço por embalagem** (no print, € 4,70). Ele faz a conta sozinho: (preço − desconto) ÷ quantidade.

**Conferência automática:** se você informar o *Document total*, o sistema soma as linhas, a entrega e os descontos e compara. Se não bater, o botão **Confirm purchase** fica bloqueado e aparece um aviso. Isso evita erro de digitação.

Tudo que você confirma fica **gravado com seu nome e a data**, na auditoria.

## 4. Anular uma compra errada

Em **Recent purchases**, cada compra tem o botão **Void** (anular).

![Anular uma compra, pedindo o motivo](img/price-history/anular.jpg)

- É obrigatório escrever o **motivo**.
- A compra **sai do histórico de preços**, mas **não é apagada**: o registro fica guardado com o motivo, para a auditoria.
- Depois de anular, você pode registrar a compra certa de novo com a mesma referência de recibo.

## Perguntas comuns

**Registrei duas vezes o mesmo recibo. O que acontece?**
O sistema reconhece a referência repetida e não duplica a compra.

**Errei um valor. Posso editar?**
Anule a compra (com o motivo) e registre de novo com o valor certo. No banco existe também a função de *corrigir*, mas ainda não há botão para ela na tela.

**Produto devolvido ou reembolsado?**
O reembolso é um lançamento à parte e nunca muda o preço que foi pago na época. No banco ele já existe, mas ainda não há botão na tela.

**O preço do pedido (Purchases) entra aqui?**
Não. Aquele é só uma estimativa para montar o pedido.

**Por que um produto aparece duas vezes?**
Porque são embalagens diferentes (ou fornecedores diferentes). Cada uma tem a sua própria história de preço.

**A IA lê o recibo sozinha?**
Ainda não. Por enquanto a digitação é manual. A base já está preparada para, no futuro, um recibo ser lido automaticamente e você só conferir e confirmar.

---
Para a parte técnica (funções, regras e erros), veja `docs/price-history.md`.
