# Documentação de Arquitetura: MVP App Financeiro

**Objetivo:** Um aplicativo web financeiro para um pequeno grupo de amigos, operando sem custos ($0) na fase MVP, projetado para ser facilmente escalável.

---

## 1. Principais Descobertas e Decisões

* **A Estratégia do "Funil" (Backend Unificado):** Para lidar com as restrições e limites das APIs gratuitas (como o limite de 25 chamadas/dia da Alpha Vantage)[cite: 1], a aplicação frontend nunca consumirá as APIs de terceiros diretamente. O backend centraliza a coleta, normaliza os dados e faz o cache no banco de dados[cite: 1].
* **Python Dita as Regras em Finanças:** A necessidade de utilizar a biblioteca `yfinance` para capturar estimativas futuras e alvos de preço gratuitamente[cite: 1] consolidou o Python como a linguagem ideal para este cenário.
* **O Despertador Independente:** O agendador de tarefas não precisa de uma conexão direta com o banco de dados. Ele atua de forma totalmente independente, enviando apenas um alerta (ping) via HTTP para que o backend inicie a rotina de atualização de dados.
* **O Fator "Desenvolvimento por IA":** Como o código será gerado majoritariamente por Inteligência Artificial, o recurso de *Branches* (ramificações) do banco de dados torna-se essencial. Ele cria um ambiente de testes isolado e seguro contra possíveis alucinações da IA na criação ou alteração de tabelas, preservando os dados reais.

---

## 2. Stack Tecnológica ($0 / MVP)

| Camada | Tecnologia | Papel na Arquitetura |
| :--- | :--- | :--- |
| **Backend** | **Python (FastAPI)** | O "cérebro". Executa os scripts de coleta em lote, consulta fontes externas como o `yfinance`[cite: 1], processa os dados e serve a API. |
| **Banco de Dados** | **Neon (PostgreSQL)** | O "cofre". Armazena as cotações, relatórios e dividendos. Oferece clonagem instantânea (*Branches*) para a IA testar novos códigos e migrações com segurança. |
| **Frontend** | **Vite (React)** | A "vitrine". Framework moderno e extremamente rápido que consumirá a sua API interna para montar os dashboards na tela dos usuários. |
| **Gráficos** | **Lightweight-charts** | O "visual profissional". Biblioteca mantida pela TradingView que entrega gráficos financeiros fluidos, garantindo o visual oficial de corretora. |
| **Agendador de Tarefas** | **GitHub Actions** | O "trabalhador noturno". Rotina baseada em cron no repositório que dispara chamadas diárias para o backend atualizar as bases de dados financeiras[cite: 1]. |

---

> **Princípio de Resiliência:** Esta arquitetura garante que a queda de qualquer API externa degrade apenas a atualização daquele dado específico[cite: 1], mantendo a aplicação web sempre rápida e acessível para os usuários através dos dados em cache no PostgreSQL.