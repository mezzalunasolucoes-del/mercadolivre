# 🔎 Raio-X Mercado Livre

Skill grátis para o **Claude** que faz um raio-X de qualquer produto que você vende (ou quer vender) no **Mercado Livre** e na **Shopee**.

Você manda o nome ou o link do produto e recebe:

- ✅ / ⚠️ / ❌ **Veredito**: vale, cuidado ou não vale
- 💰 **Lucro de verdade** por venda, com o "Você recebe" do próprio ML e o custo do seu fornecedor
- 🏷️ **Preço sugerido** e a faixa de preço em que os concorrentes vendem
- 🥊 **Top 3 concorrentes**: preço, vendidos e o que fazem melhor que você
- ✍️ **Título e descrição novos** quando o anúncio não vende
- 📈 **Histórico**: cada análise vira uma linha em um CSV, para você ver os preços caindo ou subindo com o tempo

Sem assinatura e sem API paga.

## Por que é diferente

| | Ferramentas pagas de análise | Raio-X |
|---|---|---|
| Preço | Assinatura mensal | Grátis |
| Lucro | Estimado com tabela de taxas | "Você recebe" real + custo real |
| Lojas | Uma por vez | ML, Shopee e Amazon Brasil lado a lado |
| Anúncio ruim | Só aponta o problema | Aponta e já entrega o texto novo |
| Linguagem | Termos técnicos | Português simples |

## Três modos

| Você pergunta… | Modo |
|---|---|
| "Meu preço está bom?" ou "Qual preço cobrar?" | **A. Preço** |
| "Vale a pena vender isso?" | **B. Validar produto novo** |
| "Por que meu anúncio não vende?" | **C. Consertar anúncio** |

## Instalação

**Claude Code** (terminal ou app):

```powershell
git clone https://github.com/vitor2023zelda-ui/raio-x-mercado-livre "$HOME\.claude\skills\raio-x-mercado-livre"
```

**Claude.ai** (site ou app): baixe este repositório em ZIP e envie em *Configurações → Capacidades → Skills*.

Depois, copie `meu-negocio.exemplo.md` para `meu-negocio.md` e preencha com o seu fornecedor, os seus custos e o seu lucro mínimo. Esse arquivo fica só no seu computador (já está no `.gitignore`).

## Do que precisa

- **Claude in Chrome** (extensão), logado na sua conta do ML: é o jeito confiável de ler o ML, que bloqueia robôs.
- **Firecrawl** (conector grátis), opcional: Amazon Brasil, site do fornecedor e pesquisa na web.

## Exemplo

> **Você:** raio-x da cascata pisca-pisca 400 LEDs que eu vendo a R$ 59,90
>
> **Claude:** **Veredito: ⚠️ Cuidado, dá para subir o preço** (confiança média)
> Na Amazon, a mesma cascata vende entre R$ 62,97 e R$ 79,00, e você está abaixo do mais barato com avaliações. Seu lucro hoje é R$ 18,76 (31%).
> **Faça agora:** 1) Conferir o ML no Chrome. 2) Testar R$ 64,90. 3) É produto de Natal: só vende até o dia 20 de dezembro.

## Segurança

- A skill **só lê**. Ela nunca muda preço, anúncio nem estoque sem o seu "sim".
- Não guarda senha nem token.
- Não inventa número: o que não deu para conferir aparece como `—`.

## Créditos

O método (procura × disputa, faixa que vende, ponto de equilíbrio, conserto por prioridade) foi inspirado nas skills públicas do [JoomPulse](https://github.com/joomcode/joompulse-skills) (licença MIT). O texto, a coleta grátis e os modos são próprios.

## Licença

MIT. Use, copie e melhore. Se melhorar, mande um pull request. 🙌
