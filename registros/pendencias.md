# Pendências para o Samuel

Dúvidas que só o Samuel pode responder. Os agentes acrescentam aqui; o Samuel responde e marca `[x]`.

- [ ] Mandar o manual (PDF ou fotos) do PE12G e do PE15P
- [ ] Confirmar a garantia do fabricante de cada modelo e o modelo do refil do PE12G
- [ ] Preencher `.claude/skills/raio-x-mercado-livre/meu-negocio.md` (custo já anotado: PE12G R$ 475,00, PE15P R$ 405,00). Falta: preço, "Você recebe", lucro mínimo, tipo de anúncio (Clássico ou Premium), se usa Full
- [ ] Contar como embala antes de enviar (tem foto ou vídeo de cada venda? anota o número de série?)
- [x] Dizer se o purificador vai lacrado de fábrica ou se você abre para conferir: **vai lacrado de fábrica** (Samuel, 22/12/2026)
- [ ] Começar a seguir `agentes/reclamacoes/checklist-envio.md` desde a primeira venda e anotar em `registros/envios.csv`
- [ ] Dizer onde fica a etiqueta com o número de série do PE12G e do PE15P (caixa, aparelho ou os dois)
- [ ] Autorizar ou não respostas automáticas para dúvidas simples que estão na base
- [x] Módulo Ads da Tiops: não vai ativar. Ads será lido pela API própria (`ml_ads_campanhas`, `ml_ads_anuncios`)
- [x] Informar o lucro mínimo desejado por venda com Ads (em %): **17,5% de lucro líquido** (Samuel, 22/12/2026)
- [x] Plano da Tiops: **não vai assinar** (Samuel, 22/12/2026). Vai usar a API própria do ML (`mcp-mercadolivre/`)
- [ ] Criar o app em developers.mercadolivre.com.br e fazer o login (`npm run auth` em `mcp-mercadolivre/`), com escopo de Publicidade (Mercado Ads). Passo a passo no README da pasta

### Do painel Metrizap (19/12/2026)
- [ ] Alíquota de imposto (Simples/MEI) confirmada pelo contador. Cada 1% de imposto pesa em cada venda
- [x] Custo do PE15P com todos os custos: R$ 405,00 (Samuel, 22/12/2026). Conferir se o Metrizap está com esse valor
- [ ] Quanto custa cada entrega Flex (motoboy)?
- [ ] O PE12G está à venda? Em qual conta? Ele não aparece no painel (custo informado: R$ 475,00 com todos os custos)
- [ ] Motivo dos 6 cancelamentos de 11/12 (quem cancelou: comprador, vendedor ou ML?)
- [ ] Despesas fixas por mês (contador, sistemas, pró-labore) para o DRE
- [ ] Custo real da caneta (SKU 05)

### WhatsApp
- [x] WhatsApp pela Evolution API configurado no notebook e testado (19/12/2026)
- [ ] Fazer o login do Claude Code no notebook (PowerShell → `claude`) para o atendente de orçamentos funcionar
- [ ] Dizer quais avisos quer receber (reclamação nova, pergunta sem resposta, pendência, resumo do dia)

### Sex shop (em estudo)
- [ ] Pôr no `meu-negocio.md` a meta de margem líquida, o imposto e o custo operacional por pedido
- [ ] Pedir tabela de preço a um importador para sugador, bullet, egg, plug, bolinha e vibrador ponto G
- [ ] Decidir se a categoria entra na loja
