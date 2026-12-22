# Histórico de preços pagos: referência das funções

Só **gestão** (manager, owner, developer com segundo passo concluído) lê ou grava. Estação, equipe comum e anon não veem nada. Tabelas não aceitam INSERT/UPDATE/DELETE direto: tudo passa pelas funções abaixo.

Valores sempre em **centavos inteiros** (`1250` = € 12,50). Moeda padrão: EUR.

## Conceitos

| Conceito | Regra |
|---|---|
| Estimativa | `shop_order_lines.unit_price` do pedido. **Não** é preço pago e não entra na série. |
| Compra confirmada | Gravada por `record_shop_purchase`. Só estas entram no histórico. |
| Preço por embalagem | `(bruto − desconto) / quantidade`, sem arredondar antes de agregar. |
| Média ponderada | `Σ líquido / Σ quantidade`. |
| Variação | `(atual / anterior − 1) × 100`. Sem preço anterior = N/A. |
| Série comparável | produto + embalagem + fornecedor + moeda + base de preço. Nunca se misturam. |
| Último pago | Pela **data da compra**, não pela ordem de importação. Empate no mesmo dia é sinalizado (`same_day_purchases`). |
| Desconto do pedido não rateado | As linhas ficam com `price_basis = line_net_excluding_order_discount`. |
| Correção | Cria nova revisão (`revision + 1`, `supersedes_id`) e anula a antiga com motivo. A original é preservada. |
| Reembolso | Lançamento à parte. Não muda o preço histórico. |

## Funções

Todas exigem gestão (`not_authorised` caso contrário). `p_reason` precisa ter 3+ caracteres (`reason_required`).

| Função | Retorno | O que faz |
|---|---|---|
| `record_shop_purchase(p_payload jsonb, p_import uuid = null)` | `{id, duplicate}` | Registra uma compra confirmada. Idempotente por `(supplier_code, external_ref)`: repetir devolve `duplicate: true` sem gravar de novo. Com `p_import`, marca o rascunho como confirmado. |
| `void_shop_purchase(p_id, p_reason)` | – | Anula a compra (sai do histórico, libera a referência). |
| `correct_shop_purchase(p_id, p_payload, p_reason)` | `{id, duplicate:false}` | Anula a atual e grava a revisão seguinte. Recusa se há reembolsos ativos. |
| `add_shop_refund(p_purchase, p_line, p_amount_cents, p_returned_qty, p_reason, p_occurred_on)` | uuid | Reembolso de uma linha (ou da compra inteira se `p_line` for null). Teto: o que foi pago, descontando reembolsos ativos. Data não pode ser futura. |
| `void_shop_refund(p_id, p_reason)` | – | Anula um reembolso. |
| `save_receipt_import(p_supplier, p_hash, p_source, p_file_ref, p_draft jsonb)` | uuid | Salva rascunho de comprovante. Idempotente por `(supplier, hash)`. |
| `discard_receipt_import(p_id)` | – | Descarta um rascunho (não afeta os já confirmados). |

Funções internas (sem acesso direto): `shop_purchase_write`, `shop_cents`, `shop_uuid`.

### Payload de `record_shop_purchase` / `correct_shop_purchase`

```json
{
  "supplier_code": "TSC",
  "external_ref": "REF-123",
  "purchased_on": "2026-12-10",
  "purchased_at": "2026-12-10T14:30:00Z",
  "order_id": "<uuid opcional>",
  "source_type": "manual",
  "confirmation_basis": "buyer_attestation",
  "evidence_note": "opcional",
  "delivery_fee_cents": 350,
  "service_fee_cents": 0,
  "order_discount_unallocated_cents": 0,
  "document_total_cents": 1400,
  "lines": [
    { "item_id": "<uuid ou null>", "description": "Milk", "pack_label": "6 x 1L",
      "quantity": 3, "gross_cents": 1200, "discount_cents": 150, "list_price_cents": 400 }
  ]
}
```

- `source_type`: `manual` | `receipt_upload` | `tesco_page`. `confirmation_basis`: `final_document` | `buyer_attestation`.
- `item_id` pode ser null (produto substituto): então `description` é obrigatória.
- `purchased_on`: de 2020-01-01 até hoje (Dublin). 1 a 300 linhas; quantidade 1–9999; desconto ≤ bruto.
- Se `document_total_cents` vier, precisa fechar com `Σ líquido − desconto do pedido + entrega + serviço`.

## Leitura (views, `security_invoker`)

| View | Conteúdo |
|---|---|
| `shop_price_history` | Uma linha por linha de compra **confirmada**: data, produto, embalagem, quantidade, `net_cents`, `unit_price_cents`, base de preço, origem. |
| `shop_last_paid` | Último pago por série, com `same_day_purchases`. |

Tabelas legíveis (só gestão): `shop_purchases`, `shop_purchase_lines`, `shop_purchase_refunds`, `receipt_imports`, `ai_jobs`. Todas têm trilha de auditoria.

## Códigos de erro

| Código | Quando |
|---|---|
| `not_authorised` | Não é gestão. |
| `invalid_purchase` | Carga inválida (linhas, valores, fornecedor, tipos). |
| `invalid_date` | Data inválida, anterior a 2020 ou futura. |
| `item_not_found` / `order_not_found` | `item_id` / `order_id` inexistente ou malformado. |
| `total_mismatch` | Total do documento não fecha com as linhas. |
| `duplicate_reference` | Referência já confirmada (corrida entre gravações simultâneas). |
| `reason_required` | Motivo ausente ou curto. |
| `purchase_not_found` | Compra ou reembolso inexistente. |
| `already_voided` | Já anulada. |
| `refunds_exist` | Corrigir exige anular os reembolsos antes. |
| `invalid_refund` / `refund_exceeds` | Valor, data ou linha inválidos / acima do pago. |
| `import_not_found` / `import_closed` | Rascunho inexistente / já fechado. |

## Código no app

| Arquivo | Papel |
|---|---|
| `src/lib/priceMath.ts` | Cálculos em centavos, chave de série, último pago, conciliação, `validateDraft`. |
| `src/pages/PriceHistory.tsx` | Tela `/price-history` (gestão): tabela, gráfico, registrar, anular. |
| `supabase/migrations/20261207000056_price_history.sql` | Tabelas, views e funções. |
| `supabase/migrations/20261222000057_price_uuid_validation.sql` | Validação de uuid malformado. |

Ainda sem botão na tela: corrigir e reembolsar (existem no banco). Sem chamada de IA em lugar nenhum; ver `docs/price-history-ai-ready.md`.

## Testes

- `tests/db/r22-price-history.test.ts`: regras de negócio (18 testes).
- `tests/db/r22-price-stress.test.ts`: fuzz de 2.000 cargas, propriedades contra `priceMath`, 600 operações aleatórias, privacidade.
- `src/lib/priceMath.test.ts`, `src/pages/PriceHistory.test.tsx`.
