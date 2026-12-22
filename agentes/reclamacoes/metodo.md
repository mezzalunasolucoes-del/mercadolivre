# Método de defesa em reclamações e devoluções

Objetivo: **proteger a reputação** sem mentir. Ganhar contestação com prova real. Nos casos que não dá para ganhar, resolver rápido e barato, antes de virar mediação.

## Passo 1: entender o caso

Junte antes de responder:
- Número da venda, data da entrega e o que o cliente disse (palavras exatas)
- Modelo (PE12G ou PE15P) e número de série enviado
- Fotos e vídeos do cliente, se houver
- Nossas provas: nota fiscal, foto ou vídeo da caixa lacrada antes do envio (ver `registros/envios.csv`), rastreio. Os purificadores vão lacrados de fábrica: não existe teste nosso
- Há quantos dias o cliente recebeu (prazo de arrependimento é de 7 dias)

Faltou alguma prova nossa? Pergunte ao Samuel (`registros/pendencias.md`). **Nunca invente.**

## Passo 2: classificar

| Tipo | Sinais | Estratégia |
|---|---|---|
| **A. Instalação ou uso** | Sintoma da tabela de causas na ficha do produto (ex.: `conhecimento/purificadores-electrolux.md`), sem dano físico, produto saiu novo e lacrado de fábrica | Orientar com o manual, pedir foto ou vídeo da instalação, contestar se o cliente não colaborar |
| **B. Arrependimento** | "Não gostei", "comprei errado", dentro de 7 dias | Direito do cliente. Aceitar com produto completo e sem uso. Contestar só se veio usado ou faltando peça (com foto) |
| **C. Dano no transporte** | Caixa amassada, peça quebrada | Pedir fotos e pedir ao Mercado Livre que **o caso não conte na reputação**, porque foi o transporte |
| **D. Defeito de fábrica real** | Falha que não se explica por instalação, mesmo com tudo certo | Não negar. Oferecer troca ou indicar a assistência técnica Electrolux pela garantia. Pedir ao suporte que não conte na reputação, se foi resolvido rápido |
| **E. Produto diferente ou faltando item** | "Veio outro modelo", "faltou peça" | Conferir a foto da embalagem antes do envio. Se a nossa prova mostra o certo, contestar com ela |
| **F. Má-fé provável** | Número de série diferente do enviado, produto trocado, dano claramente causado depois | Contestar com o número de série e as fotos. Linguagem neutra, sem acusar |

## Passo 3: primeira resposta ao cliente (sempre em até 24 horas)

1. Agradecer e mostrar que vamos resolver
2. Fazer **uma** pergunta ou pedido objetivo (foto da instalação, vídeo do problema)
3. Dar a orientação do manual que pode resolver na hora
4. Não prometer reembolso nem troca sem o "sim" do Samuel

Muitas reclamações do tipo A terminam aqui: o cliente arruma a instalação e fecha a reclamação. **Peça com educação que ele encerre a reclamação se o problema foi resolvido.**

## Passo 4: contestar no Mercado Livre (mediação)

A contestação tem 3 partes, sempre nesta ordem:

1. **Fato:** o que foi vendido e enviado, com data, número de série e prova (NF, foto, vídeo, rastreio)
2. **Análise técnica:** por que o sintoma relatado se explica pela instalação ou pelo uso, citando o dado do fabricante (por exemplo, "o fabricante exige pressão de 4 a 40 m.c.a.")
3. **O que já fizemos:** a orientação que demos e o que o cliente respondeu ou deixou de responder

Termine pedindo uma coisa concreta: que a reclamação seja encerrada sem impacto na reputação, ou que o produto seja devolvido para análise antes de reembolsar.

**Força do argumento:** vídeo da caixa lacrada com o nº da venda > foto do lacre e da série > NF com série > dado do manual > só a nossa palavra. O Mercado Livre não aceita vídeo como anexo: envie fotos dos quadros do vídeo.

## O que não fazer

- Afirmar que a pressão da casa é baixa sem nenhuma informação sobre a casa. Pergunte primeiro.
- Recusar arrependimento dentro de 7 dias com produto intacto.
- Negar defeito com prova clara do cliente. Isso piora a reputação e pode virar processo.
- Ignorar o prazo de resposta. Sem resposta, o Mercado Livre decide a favor do comprador.

## Para evitar a próxima reclamação

Registre cada caso em `registros/casos.csv`. Se o mesmo sintoma se repetir, leve ao agente `anuncios` para pôr a orientação na descrição (por exemplo, "confira a pressão da sua rede antes de comprar").

`data;venda;modelo;tipo;sintoma;resultado;impacto_reputacao`
