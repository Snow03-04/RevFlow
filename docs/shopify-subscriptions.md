# Leitura das subscrições Shopify

O RevFlow recebe o nome do plano por `Shop.plan.publicDisplayName`. A ligação da app à Shopify não dá acesso à faturação das outras apps. A leitura completa usa apenas o ecrã **Definições → Plano** e a ligação **Ver todas as subscrições** da sessão autorizada da loja. Uma ligação Shopify corresponde a uma conta de faturação, mesmo que partilhe uma loja nos relatórios.

## Sincronização local

Executa `node --env-file=<ficheiro local> scripts/shopify-subscriptions.cjs --list` com `REVFLOW_SUBSCRIPTIONS_OWNER` definido para o email do titular autorizado. Mantém as credenciais do ambiente só no servidor ou no processo local. O comando devolve a lista das lojas ligadas à conta e os seus endereços de plano.

1. Abre os endereços no navegador integrado. Confirma o identificador da loja no endereço final. Lê o nome do plano, o preço atual, a moeda, a periodicidade e a data de fim de promoção quando existir. Ignora valores riscados, câmbio estimado, taxas de cartão e limites de utilização.
2. Segue **Ver todas as subscrições**. Espera que as apps acabem de carregar. Confere o número de apps pagas que a Shopify indica, incluindo testes. Só usa zero quando a Shopify mostrar explicitamente que não há apps. Uma lista incompleta, acesso recusado, outra loja, campos ambíguos ou cobrança adicional que o formato não represente exigem omitir a loja e assinalá-la.
3. Constrói uma lista JSON com uma entrada por domínio confirmado. Este exemplo mostra apenas o formato.

```json
[{
  "domain": "exemplo.myshopify.com",
  "count": 3,
  "details": {
    "plan": {
      "name": "Advanced",
      "price": {"amount": 1, "currency": "EUR", "interval": "month"},
      "promoEnd": "2027-01-15"
    },
    "apps": [
      {"name": "Exemplo A", "usage": true},
      {"name": "Exemplo B", "usage": true, "trialEnd": "2027-01-12"},
      {"name": "Exemplo C", "usage": false, "price": {"amount": 3.99, "currency": "USD", "interval": "days30"}, "renews": "2027-01-29"}
    ]
  }
}]
```

As datas são AAAA-MM-DD. Os períodos são `month`, `days30`, `quarter`, `year` e `week`. Usa a moeda original e as unidades monetárias com ponto decimal. Omite campos opcionais ausentes. Para uma app com preço fixo e consumo usa `price` e `usage: true`. `trialEnd` e `promoEnd` incluem o último dia apresentado. Preserva os nomes de apps no painel. Não inferir datas.

4. Envia o JSON em UTF-8 pela entrada padrão do mesmo comando, primeiro com `--check`, depois com `--apply`. Este último grava apenas as leituras completas cujo plano corresponde ao da API. Uma nova leitura substitui a anterior para a mesma ligação, sem criar duplicados. O código de saída 2 indica cobertura parcial. Confirma o número de lojas e apps gravadas. As omitidas conservam a leitura anterior, que deixa de entrar nos totais após 36 horas ou quando passa uma data confirmada.
5. Não guardes os textos originais, cookies nem palavras-passe. Não alteres a conta Shopify, os planos, pagamentos, apps, configurações ou permissões. Nunca uses o domínio de outra conta como substituto.
