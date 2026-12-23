# DS Lodge – leitor de pedidos do Tesco (extensão do Chrome)

Lê um pedido **já finalizado** aberto em `www.tesco.ie` e o entrega ao app como **rascunho**. Só entra no
Price history depois que a gestão revisa e confirma. Sem IA. Não clica, não compra e não altera nada no Tesco.

> **Situação: piloto.** A leitura foi testada com páginas simuladas. Ainda não foi conferida em um pedido real.

## Instalar
1. Descompacte a pasta `tesco` em um lugar fixo do computador.
2. No Chrome, abra `chrome://extensions` e ligue **Developer mode**.
3. Clique em **Load unpacked** e escolha a pasta. Fixe o ícone na barra.

Atualizar: troque os arquivos da pasta e clique em recarregar em `chrome://extensions`. Remover: **Remove** na mesma tela.

## Usar
1. No Tesco, abra os detalhes do pedido finalizado e clique no ícone da extensão.
2. Confira a lista e clique em **Review in DS Lodge**. O app abre com o formulário preenchido (login normal da gestão).
3. Compare com o comprovante, complete o que ficou em branco e clique em **Confirm purchase**.

Se a leitura falhar, **Copy page layout for support** copia a estrutura da página com nomes e números mascarados.
Confira o texto antes de enviar.

## Permissões
| Permissão | Motivo |
|---|---|
| `activeTab` + `scripting` | ler a aba aberta, só depois do clique no ícone |
| `storage` | guardar o rascunho na memória até o app recebê-lo (some ao fechar o Chrome; vale 2 horas) |
| `ds-lodge.vercel.app` | entregar o rascunho à página do app |

Não há acesso permanente ao Tesco, cookies, histórico, senha nem chave do banco. Quem grava é o app, com a sessão da pessoa.

## Arquivos
`capture.js` (leitura) · `diagnose.js` (estrutura mascarada) · `popup.*` (janela) · `background.js` (guarda e entrega) · `bridge.js` (ponte no app).
O contrato do rascunho está em `src/lib/receiptDraft.ts`. Uma IA futura só precisa produzir esse mesmo formato.
