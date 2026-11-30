// Conteúdo do Manual completo (português). Os nomes de botões e telas ficam em inglês, como aparecem no sistema.
// Cada seção: id, part, title, who ("all" | "admin" | "staff"), imgs (nomes em docs/manual/shots-pt), diagram (chave de diagramas.mjs),
// what (para que serve), steps (como fazer), cases (situações), tips (dicas), warn (atenção).
export const PARTS = [
  "1. Comece por aqui",
  "2. Residentes e presença",
  "3. Ocorrências e códigos de report",
  "4. Serviços do dia a dia",
  "5. Equipe e gestão (Admin)",
  "6. Configurações",
  "7. Celular, tema e dia a dia",
  "8. Apêndices",
];

export const WHO = { all: "Staff e Admin", admin: "Somente Admin", staff: "Conta de casa (Staff)" };

export const INTRO = [
  ["Para quem é este manual", "Para qualquer pessoa que use o sistema: a recepção de cada casa, os Admins (gestão) e quem for aprender o trabalho. Cada tela tem a mesma ordem: para que serve, como usar, situações comuns e dicas. Os diagramas mostram o caminho das informações; os prints são telas reais (com dados inventados, nenhum morador de verdade aparece)."],
  ["Como ler", "Os nomes dos botões, abas e telas ficam em inglês, exatamente como aparecem no sistema (por exemplo Seen, Hand Over Shift, Save Entry). O resto do texto está em português. Em cada seção, o selo \"Quem usa\" diz se a tela é de todos ou só do Admin."],
  ["Endereço do sistema", "https://ds-lodge.vercel.app — funciona no computador e no celular, e pode ser instalado como aplicativo (veja a parte 7)."],
];

export const SECTIONS = [
  // ============================================================ 1. COMECE POR AQUI
  {
    id: "oque", part: 0, title: "O que é o sistema", who: "all", diagram: "mapa",
    what: "É o caderno digital das duas casas, 47/48 Amiens St. e Connolly Lodge. Tudo o que antes ia para o papel — presença dos moradores, livro de ocorrências, manutenção, geladeiras, jantar, roupa, escala e horas — fica num só lugar, com data, hora e o nome de quem registrou. O que está escrito não se apaga: corrige-se com uma nova anotação, e tudo fica no histórico (Audit).",
    steps: [
      "O menu fica à esquerda (no celular, na barra de baixo). Ele tem grupos que abrem e fecham.",
      "O número vermelho ao lado de um grupo soma os avisos que há dentro dele.",
      "Cada casa tem a sua conta; o Admin vê as duas e troca de casa pelo botão Amiens | Connolly no topo.",
    ],
    tips: ["Se você só quer saber o que fazer no turno, vá direto à seção \"Rotina do turno\"."],
  },
  {
    id: "perfis", part: 0, title: "Quem usa e o que cada pessoa vê", who: "all", diagram: "perfis",
    what: "O sistema tem dois tipos de acesso. A conta de casa (Staff) é a da recepção: cada casa tem a sua e só enxerga a própria casa. A conta Admin (Manager, Owner ou Developer) enxerga as duas casas e cuida da escala, das compras, dos relatórios e das configurações. Porters e Cleaners aparecem na escala, mas não têm login.",
    steps: [
      "Conta de casa: digite o e-mail e a senha da casa. Quem está de plantão usa essa conta.",
      "Conta Admin: e-mail, senha e, em seguida, um código que chega por e-mail (segunda etapa de segurança).",
      "Quem foi desativado em People é desconectado na hora e não entra mais.",
    ],
    warn: "Registros mostram o nome de quem fez a ação. Na conta de casa, o autor das notas do Handover é escolhido no campo Author (quem está de plantão).",
  },
  {
    id: "entrar", part: 0, title: "Como entrar e sair", who: "all", imgs: ["00-login"],
    what: "A tela de entrada pede Email e Password. Depois do primeiro acesso você troca a senha provisória por uma sua.",
    steps: [
      "Abra https://ds-lodge.vercel.app no navegador.",
      "Digite Email e Password e clique em Sign in.",
      "Se a senha for provisória, o sistema pede uma nova: mínimo de 10 caracteres, com letras e números.",
      "Contas Admin: clique em Send code, abra o e-mail e use o código (ou o link) para concluir.",
      "Para sair, clique em Sign out, no canto superior direito.",
    ],
    tips: ["O sistema NÃO desconecta por inatividade. Quem sai de um computador compartilhado precisa clicar em Sign out.", "Esqueceu a senha? Peça a um Admin para usar Reset password em People: você recebe uma provisória."],
  },
  {
    id: "dia", part: 0, title: "Dia operacional, turnos e horários", who: "all", diagram: "dia",
    what: "O \"dia\" do sistema vai das 07:00 às 07:00 (hora de Dublin). O turno Day vai das 07:00 às 19:00 e o Night das 19:00 às 07:00. O Float cobre as duas casas das 12:00 às 24:00. Por isso, à 01:00 de terça-feira ainda é o dia de segunda.",
    steps: [
      "O topo da tela mostra o dia da semana, a data e a hora do sistema.",
      "A Home mostra o dia operacional e o turno atual no cartão grande.",
      "Os horários da Check-In List e dos Welfare Checks do Handover ficam em Settings > System (só Admin altera).",
    ],
  },
  {
    id: "home", part: 0, title: "Home: o painel do dia", who: "all", imgs: ["01-home", "01c-home-atencao"],
    what: "A primeira tela depois do login. Resume o dia: quem está de plantão, ocupação das camas, Check-Ins e Seen, manutenção aberta, gráficos dos últimos dias e os pontos que precisam de atenção.",
    steps: [
      "Cartão grande no topo: dia operacional, turno atual e atalho para os No Shows da noite.",
      "On duty now: quem está nos turnos Office de cada casa e no Float.",
      "Cartões de cada casa: camas ocupadas e livres, Seen de hoje, Check-Ins e Welfare Checks feitos e quem está em ausência.",
      "Open maintenance: pedidos por prioridade (urgent, normal, low) e quantos passaram do prazo.",
      "Needs attention (vermelho): Warning cujo código ainda não foi confirmado e geladeira fora da faixa sem resposta. Cada linha mostra o código; clique nele para abrir o registro no Handover.",
      "Admin: o filtro 7d / 14d / 30d / 90d muda o período dos gráficos; os cartões podem ser minimizados.",
    ],
    tips: ["O Admin vê as duas casas lado a lado; a conta de casa vê só a sua.", "Os números são links: clique para abrir a lista por trás deles."],
  },
  {
    id: "notice", part: 0, title: "Notice Board: avisos da gestão", who: "all", imgs: ["01d-notice-board"],
    what: "O quadro de avisos fica no topo da Home, ao lado do cartão do dia. Só o Admin publica; todas as pessoas das casas leem. Todo aviso aparece assinado como MANAGEMENT, não importa qual Admin o publicou (o histórico Audit guarda quem foi).",
    steps: [
      "Todos: os avisos mais novos aparecem primeiro; role o quadro para ver os outros. Sem avisos, a equipe nem vê o quadro.",
      "Admin: clique em New Notice, escreva o texto (até 1.000 caracteres), escolha For (Both houses, Amiens ou Connolly) e, se quiser, Show until (data em que o aviso some sozinho).",
      "Admin: Edit corrige o texto e Remove tira o aviso do quadro (fica no Audit).",
    ],
    tips: ["Use para avisos que todo o turno precisa ler: simulacro de incêndio, manutenção programada, reunião, mudança de regra."],
  },
  {
    id: "rotina", part: 0, title: "Rotina do turno em resumo", who: "all", diagram: "rotina",
    what: "O caminho de um turno comum, do começo ao fim.",
    steps: [
      "Entrou no turno: abra a Home e veja o que está pendente.",
      "Handover: clique em Open shift para assumir o turno (quem entra é quem assina as anotações).",
      "Nos horários marcados (12:00, 18:00 e 22:00) faça a Check-In List: Seen, Not seen ou Absence para cada cama. De 2 em 2 horas, marque o Welfare Check no Handover.",
      "Durante o turno registre tudo no Handover. Quebrou algo? New Maintenance Request. Conduta de morador? New Warning.",
      "Jantar: marque quem recebeu a refeição em Dinner. Geladeiras: registre a temperatura em Fridge. Entregas: Food Delivery. Roupa (Connolly): Laundry.",
      "Fim do turno: confira o Seen do turno e use Hand Over Shift no Handover.",
    ],
    tips: ["Se algo não bate (um morador sumiu, a temperatura saiu da faixa), registre na hora: o Admin recebe o aviso."],
  },

  // ============================================================ 2. RESIDENTES E PRESENÇA
  {
    id: "residents", part: 1, title: "Residents: a lista de residentes", who: "all", imgs: ["03-residents"],
    what: "A lista de todos os moradores da casa, com quarto, cama, data de nascimento, PASS ID, data de entrada e quantas Warnings têm. É daqui que se admite alguém novo e que se abre o perfil de cada pessoa.",
    steps: [
      "Use a busca (nome, quarto ou PASS ID) e o filtro Living here / Former.",
      "Clique no nome para abrir o perfil.",
      "A coluna Warnings é um link: abre as advertências daquela pessoa.",
      "Para receber alguém novo, clique em Admit Resident.",
    ],
    tips: ["A lista mostra só os moradores da casa que você está vendo. Ex-moradores aparecem em Former."],
  },
  {
    id: "admit", part: 1, title: "Admit Resident: receber um morador", who: "all", imgs: ["03b-admit"], diagram: "morador",
    what: "O formulário de entrada. O PASS ID é obrigatório e é por ele que o sistema reconhece quem já passou pela casa: ele nunca se repete.",
    steps: [
      "Clique em Admit Resident (na lista de Residents ou numa cama livre do Bed map).",
      "Digite o PASS ID primeiro. Se já existir um ex-morador com esse número, o sistema pergunta: clique em Use former record e o cadastro volta, com uma nova estadia.",
      "Se a pessoa ainda é moradora, o sistema avisa e não deixa admitir de novo.",
      "Para um morador novo, preencha First name, Surname e Date of birth.",
      "Em Bed, escolha uma cama livre. Deixe Now marcado ou informe a data e a hora da entrada.",
      "Clique em Admit Resident.",
    ],
    tips: ["Só aparecem camas livres. Camas \"canceladas\" voltam a ser livres quando a saída é confirmada."],
  },
  {
    id: "profile", part: 1, title: "Perfil do morador", who: "all", imgs: ["04-resident-profile", "04d-perfil-ocorrencias"],
    what: "A ficha completa: dados da pessoa, estadias, Warnings e todas as anotações do Handover que citam o nome dela, cada uma com o seu código de report. Daqui se transfere a pessoa de cama ou se decide a saída.",
    steps: [
      "Abra o perfil pela lista de Residents. Abrir um perfil fica registrado no histórico.",
      "Edit details corrige os dados (nome, data de nascimento, PASS ID).",
      "Transfer muda a pessoa de cama ou de quarto, mantendo o histórico.",
      "Cancel Bed, Confirm Cancellation e Withdraw Cancellation conduzem a saída (próxima seção).",
      "New Warning lança uma advertência.",
      "Em Handover (no perfil) aparecem as ocorrências que citam a pessoa; clique no código para abrir a anotação.",
    ],
    tips: ["Para citar uma pessoa numa anotação, digite @ e o nome no Handover: a nota aparece no perfil dela."],
  },
  {
    id: "cancelbed", part: 1, title: "Cancel Bed: a saída de um morador", who: "all", imgs: ["04b-cancel-bed", "04c-cancel-bed-codigo"], diagram: "morador",
    what: "A saída acontece em duas etapas. Qualquer pessoa da equipe decide o Cancel Bed e escreve o motivo (obrigatório). O Admin confirma com Confirm Cancellation e só então a cama é liberada. Se a pessoa reaparecer, Withdraw Cancellation desfaz a decisão.",
    steps: [
      "No perfil, clique em Cancel Bed.",
      "Escreva o motivo (por exemplo: saiu sem avisar, bed needed for a new admission) e confirme.",
      "O sistema cria uma entrada no Handover e mostra um pop-up com o código do report (clicável).",
      "O Admin abre o perfil e clica em Confirm Cancellation quando a saída é real.",
      "Se foi engano, Withdraw Cancellation retira a decisão.",
    ],
    warn: "Cancel Bed, Confirm Cancellation e Withdraw Cancellation geram um código cada. O motivo é obrigatório: o botão fica cinza até você escrevê-lo.",
  },
  {
    id: "roomcheck", part: 1, title: "Check-In List", who: "all", imgs: ["05-room-check", "05b-welfare-check-ontem"],
    what: "A conferência de presença nos horários do dia (por exemplo 12:00, 18:00 e 22:00). Para cada cama você marca o que viu.",
    steps: [
      "Escolha o horário do check no topo (Check 12:00, Check 18:00…).",
      "Quando o horário chega, a lista abre. Para cada morador clique em Seen, Not seen ou Absence.",
      "Use as teclas rápidas do cartão Keyboard para ir mais depressa.",
      "Print sheet imprime a folha, se precisar de papel.",
    ],
    tips: ["O check só pode ser lançado dentro da janela de tolerância (Settings > System). Passou do tempo? Fale com o Admin.", "Quem foi marcado Seen na Check-In List já conta como visto no turno: 12:00 e 18:00 contam como Seen Day; 22:00 conta como Seen Night."],
  },
  {
    id: "seen", part: 1, title: "Seen: quem foi visto no turno", who: "all", imgs: ["06-seen", "06b-seen-ontem"], diagram: "presenca",
    what: "O controle de quem foi visto no turno inteiro (Seen Day ou Seen Night). Check-In List, Dinner e chegada contam como visto.",
    steps: [
      "Escolha Seen Day ou Seen Night e o dia operacional.",
      "Deixe Only not seen yet marcado para ver só quem falta.",
      "Clique em Seen ao lado de quem você viu.",
      "Viu a pessoa antes? Use Seen at… e informe a hora.",
    ],
    tips: ["Quem passa o dia sem ser visto e sem ausência vira No Show."],
  },
  {
    id: "absences", part: 1, title: "Absences: ausências avisadas", who: "all", imgs: ["07-absences", "07b-absence-new"],
    what: "O registro de quem saiu por um tempo (hospital, visita à família, viagem). A cama fica guardada e a pessoa não vira No Show.",
    steps: [
      "Clique em New Absence.",
      "Escolha o residente, o motivo, a data de saída e a volta prevista.",
      "Quando a pessoa voltar, clique em Confirm Return na linha dela.",
      "Ausências com a volta atrasada aparecem como pendência na Home.",
    ],
    tips: ["Registre a ausência antes do check: assim a pessoa aparece como Absence e não como Not seen."],
  },
  {
    id: "noshows", part: 1, title: "No Shows", who: "all", imgs: ["08-no-shows"],
    what: "A lista de quem não foi visto durante o dia operacional e não tinha ausência. É o que a gestão revisa de manhã.",
    steps: [
      "Abra No Shows e escolha o dia (a lista final do dia anterior é fechada às 07:00).",
      "Confira cada nome: a pessoa realmente não apareceu?",
      "Se foi engano, registre o Seen que faltou ou a ausência.",
      "O Admin recebe um aviso quando alguém chega ao limite mensal de No Shows (Settings > System).",
    ],
    tips: ["A Home tem um atalho (No Shows) com o resumo da noite."],
  },
  {
    id: "warnings", part: 1, title: "Warnings: advertências", who: "all", imgs: ["09-warnings", "09b-warning-novo"], diagram: "warning",
    what: "As advertências aos moradores: Warning e Final Warning. Elas não vencem nem bloqueiam nada: servem de histórico. Cada advertência gera uma entrada no Handover e um código de report, e o sistema pede que você digite o código de novo para confirmar que viu.",
    steps: [
      "Clique em New Warning.",
      "Escolha o residente e o tipo (Warning ou Final Warning).",
      "Descreva em What happened o que aconteceu. Se já existe um report sobre o mesmo fato, use \"Use a report that already exists\".",
      "Clique em salvar. Aparece o pop-up com o código (próxima página).",
      "Use os filtros (busca, tipo, status, quem emitiu, datas) para achar qualquer advertência.",
    ],
    tips: ["A advertência aparece também no perfil do morador e na coluna Warnings de Residents."],
  },
  {
    id: "warningcode", part: 1, title: "Warning: o código e a confirmação", who: "all", imgs: ["09c-warning-codigo", "09e-warning-nao-confirmado"],
    what: "Depois de salvar uma Warning ou Final Warning, o sistema mostra um pop-up com o código do report. Ele não fecha sozinho: você precisa digitar o código outra vez para confirmar que viu e anotou. É uma garantia de que a advertência foi lida por uma pessoa.",
    steps: [
      "Leia o código (por exemplo AMS261130008). O botão Copy copia para você colar onde precisar.",
      "Digite o mesmo código no campo \"Type the report code again\" e clique em Confirm.",
      "Código errado? O sistema avisa e você tenta de novo.",
      "Se fechar a página sem confirmar, a Warning continua registrada, mas fica marcada \"Warning code not confirmed\" na lista, no Handover e na Home (em vermelho). Abra a Warning e clique na etiqueta para confirmar depois.",
    ],
    tips: ["O Admin pode desligar a exigência de digitar o código em Settings > System > Report codes."],
  },
  {
    id: "finalwarning", part: 1, title: "Desativar uma Final Warning", who: "admin", imgs: ["09f-final-warning-desativar"], diagram: "finalwarning",
    what: "Só o Admin desativa uma Final Warning (que aparece como FW na lista). O sistema mostra o código do report original, pergunta se você quer mesmo desativar e pede o motivo.",
    steps: [
      "Em Warnings, clique em Deactivate Final Warning na linha da pessoa.",
      "Confira o código do report original (clicável) e escreva o Reason.",
      "Clique em Yes, deactivate (ou No para desistir).",
      "O sistema cria uma nova entrada no Handover, com código próprio, e mostra o pop-up.",
    ],
    tips: ["A advertência continua no histórico, marcada como Inactive."],
  },
  {
    id: "beds", part: 1, title: "Bed map", who: "all", imgs: ["10-bed-map"],
    what: "O mapa visual de todas as camas por quarto: livre, ocupada, em ausência, cancelada ou fora de serviço.",
    steps: [
      "Abra Bed map e olhe cada quarto. O topo mostra quantas camas estão ocupadas, livres e fora de serviço.",
      "Clique numa cama ocupada para ir ao perfil do residente.",
      "Numa cama livre, clique para admitir alguém.",
      "Camas marcadas \"Bed cancelled\" aguardam a confirmação da saída.",
    ],
    tips: ["Criar, renomear ou tirar camas de serviço é com o Admin, em Settings > Registers."],
  },
  {
    id: "continuity", part: 1, title: "Continuity: a folha para emergências", who: "all", imgs: ["17b-continuity"],
    what: "Uma folha de ocupação e de chamada de incêndio que funciona mesmo sem internet. O sistema a atualiza a cada hora e guarda uma cópia no próprio aparelho.",
    steps: [
      "Abra Continuity: a folha mostra cada quarto, cama, morador, data de nascimento e PASS ID.",
      "Refresh atualiza agora; Print imprime.",
      "Numa emergência, use a folha impressa: a coluna Outside é para marcar quem já saiu do prédio.",
    ],
    tips: ["Imprima uma cópia e deixe na mesa da recepção."],
  },

  // ============================================================ 3. OCORRÊNCIAS E CÓDIGOS
  {
    id: "handover", part: 2, title: "Handover: o livro de ocorrências", who: "all", imgs: ["11-handover", "11b-handover-nova-nota"], diagram: "handover",
    what: "O livro oficial de cada turno e a passagem de turno. Cada anotação tem tag, autor, hora e código de report, e fica para sempre.",
    steps: [
      "Faixa Welfare Checks every 2 hours: um clique em cada horário registra o Welfare Check do turno.",
      "Open shift: o turno é aberto por quem assume (escolha em Incoming staff member). Float: use Start Float shift quando houver Float.",
      "Escreva a anotação na caixa grande. Use @ para citar um morador ou colega.",
      "Escolha as tags (Incident / Safety, Gardaí / Ambulance, Health / Medical, Damage / Property, Resident conduct, Visitor / External service, Delivery, General). As tags vermelhas avisam os Admins.",
      "Confira o Author. Por padrão é quem está no turno aberto; use Add colleague para incluir até 3 colegas.",
      "O fato aconteceu antes? Desmarque Now e informe a hora.",
      "Clique em Save Entry. O sistema mostra o código no aviso (\"Entry added. AMS…\").",
      "No fim do turno, clique em Hand Over Shift.",
      "Errou? Debaixo de cada report estão os botões Amend (editar o texto) e Void (anular, escrevendo o motivo). Valem para notas, manutenção, Warning, Cancel Bed e geladeira. O report anulado continua na lista, riscado, e o Audit registra quem editou ou anulou.",
    ],
    cases: [
      ["Se quebrou algo", "Use New Maintenance Request, direto da tela."],
      ["Se um morador se comportou mal", "Use New Warning, direto da tela."],
      ["Se esqueceu de anotar na hora", "Desmarque Now, informe a hora real e escolha o motivo do atraso."],
    ],
    tips: ["Se ninguém cobre o Float, o sistema mostra \"No Float on shift\" e você pode iniciar o turno do Float.", "Notas não se apagam: o autor ou o Admin corrige ou anula com um motivo."],
  },
  {
    id: "codigo", part: 2, title: "O código de report", who: "all", imgs: ["11c-handover-nota-registrada", "11d-handover-codigos"], diagram: "codigo",
    what: "Cada fato importante do Handover recebe um código único, como AMS261130008. O código identifica a casa (AMS ou CNL), o dia do registro e a ordem no dia. Ele aparece como uma etiqueta clicável em todos os lugares: Handover, perfil do morador, Warnings, Home, Audit e nas notificações.",
    steps: [
      "Ao salvar uma nota, uma Warning, um pedido de manutenção, um Cancel Bed ou uma leitura de geladeira fora da faixa, o código aparece num aviso ou pop-up.",
      "Clique em Copy para copiar. Clique em Open report para abrir o registro.",
      "Clicar num código abre o Handover no dia daquela entrada, com a linha em destaque.",
      "No título dos avisos no celular do Admin o código vem na frente.",
    ],
    tips: ["O código nunca muda. Se o registro for anulado, o código não é usado de novo.", "O prefixo (AMS, CNL) é definido pelo Admin em Settings > Registers > Houses e só vale para códigos novos."],
  },
  {
    id: "busca", part: 2, title: "Buscar um report pelo código", who: "all", imgs: ["11e-handover-busca-codigo"],
    what: "Tem um código anotado e quer ver o registro? A caixa Report code do Handover abre a anotação direto, mesmo que seja de outro dia (e, para o Admin, de outra casa).",
    steps: [
      "No Handover, digite o código na caixa Report code (por exemplo AMS261130008) e clique em Open.",
      "O Handover abre no dia daquela entrada e a rola até ela, em destaque.",
      "Se o código não existir, o sistema avisa: \"No report with that code\".",
      "Para ver a pessoa citada, clique no nome (chip @) dentro da anotação.",
    ],
  },
  {
    id: "maintenance", part: 2, title: "Maintenance: pedidos de conserto", who: "all", imgs: ["12-maintenance", "12c-manutencao-preenchida", "12d-manutencao-codigo"], diagram: "manutencao",
    what: "Os pedidos de conserto: lâmpada queimada, caldeira sem água quente, janela quebrada. Cada pedido tem prioridade, prazo sugerido e código de report.",
    steps: [
      "Clique em New Maintenance Request.",
      "Em Where, diga o local (Room 4, Kitchen, Corridor). Em What happened, descreva o problema em poucas palavras.",
      "Escolha Urgent, Normal ou Low: o prazo sugerido muda sozinho.",
      "Clique em Save. O pop-up mostra o código do report (clicável).",
      "Na lista, Open mostra os pedidos abertos e Resolved os resolvidos. Os atrasados aparecem como Overdue.",
      "Admin: quando o prazo passa, o sistema abre um lembrete: Resolved, In progress (novo prazo), On hold (com nota) ou Remind me in 24 h.",
    ],
    tips: ["Urgent é para risco à segurança ou falta de serviço essencial (água quente, aquecimento, tranca).", "Pedidos vencidos geram um lembrete para o Admin ao entrar."],
  },
  {
    id: "tasks", part: 2, title: "Daily Tasks", who: "all", imgs: ["02-daily-tasks"],
    what: "A lista de tarefas do turno ou de uma pessoa. Podem ser pontuais (Extra task) ou repetir todo dia (Recurring task).",
    steps: [
      "Abra Daily Tasks, escolha o dia e Day ou Night.",
      "Clique em Sign quando fizer a tarefa: fica registrado quem fez e a hora.",
      "Na hora de cada tarefa (o horário \"ref.\" ou o prazo), abre sozinho um pop-up \"Time for a task\" com as tarefas que ainda não foram assinadas: Open Daily Tasks leva para a lista e Later adia o aviso por 10 minutos.",
      "Stop repeating encerra uma tarefa recorrente. Pass to the shift passa a tarefa para o turno seguinte.",
      "Admin: Recurring task e Extra task criam tarefas novas, para o turno ou para uma pessoa.",
    ],
    tips: ["Se houver tarefas atrasadas, o sistema avisa ao entrar."],
  },

  // ============================================================ 4. SERVIÇOS
  {
    id: "fridge", part: 3, title: "Fridge: temperatura das geladeiras", who: "all", imgs: ["13-fridge", "13b-geladeira-leitura", "13c-geladeira-codigo"], diagram: "geladeira",
    what: "O registro da temperatura de cada geladeira, para a segurança dos alimentos. A faixa aceita (por exemplo 0–5 °C) é definida pelo Admin. Cada leitura fora da faixa vira um registro com código e um ponto de atenção.",
    steps: [
      "Escolha a geladeira (cada uma tem a sua leitura).",
      "Digite a temperatura em Temperature (°C). Campo vazio não vale: digite o número lido.",
      "Se quiser, escreva uma Note e clique em New Reading.",
      "Dentro da faixa: o cartão fica verde (\"Within range\").",
      "Fora da faixa: o cartão fica vermelho, o Admin recebe o aviso na hora e aparece um pop-up com o código do report.",
      "O ponto vermelho no Handover e na Home só sai com uma nova leitura dentro da faixa ou com Mark as handled (escreva o que foi feito).",
    ],
    tips: ["Leitura errada? Use Correct na linha para corrigir."],
  },
  {
    id: "delivery", part: 3, title: "Food Delivery: entregas de fornecedor", who: "all", imgs: ["14-deliveries", "14b-delivery-new"], diagram: "entrega",
    what: "O registro dos alimentos recebidos. O fornecedor vem de uma lista (Tesco, Ripley's…) e os campos obrigatórios mudam conforme o fornecedor.",
    steps: [
      "Clique em New Delivery.",
      "Escolha o fornecedor e escreva o produto.",
      "Preencha Batch code e Best before quando o fornecedor exigir (por exemplo, Ripley's exige; Tesco não).",
      "A temperatura é só um registro (sem limite nem alerta), a menos que o cadastro do fornecedor peça.",
      "Clique em Save. Produtos perto do vencimento ficam marcados com \"expires soon\" e geram aviso.",
      "Entrega do Tesco: quem está de plantão registra o recebimento; o Admin vincula a entrega ao pedido em Purchases.",
    ],
    tips: ["Use as abas por fornecedor (All suppliers, Tesco, Ripley's) para filtrar a lista."],
  },
  {
    id: "dinner", part: 3, title: "Dinner: o jantar", who: "all", imgs: ["15-dinner", "15b-dinner-ontem"],
    what: "O controle de quem recebeu o jantar (servido das 18:00 às 22:00). Quem pega a refeição conta como Seen Night.",
    steps: [
      "Escolha o dia no topo.",
      "Clique em Received ao lado de cada morador que pegou a refeição, ou digite @ e o nome na caixa de cima.",
      "O contador mostra quantos foram servidos e quantos não pegaram.",
      "No fim, clique em Close leftovers para encerrar as sobras.",
    ],
    tips: ["Marcar fora do horário (antes das 18:00) pede confirmação."],
  },
  {
    id: "laundry", part: 3, title: "Laundry: lavanderia", who: "all", imgs: ["16-laundry"],
    what: "O controle das máquinas de lavar e secar do Connolly. Mostra se cada máquina está livre, em uso ou parada, e por quem.",
    steps: [
      "Escolha a máquina livre (A · Wash, A · Dry, B · Wash, B · Dry) e clique em Start.",
      "Indique o morador que está usando. A máquina passa a mostrar quem e desde quando.",
      "Quando terminar, finalize a máquina para liberá-la.",
    ],
    tips: ["Máquina quebrada? O Admin a coloca fora de uso em Settings > Registers > Laundry."],
  },
  {
    id: "notifications", part: 3, title: "Notifications: central de avisos", who: "all", imgs: ["17-notifications"], diagram: "avisos",
    what: "A central de avisos: geladeira fora da faixa, manutenção nova ou vencida, entrega, Warning registrada, horas para confirmar, cobertura da escala abaixo do mínimo.",
    steps: [
      "Abra Notifications. Os não lidos têm um ponto colorido.",
      "Clique em Mark as read em cada aviso quando tratar do assunto, ou em Mark all as read para limpar a lista.",
      "O código do report aparece no aviso e abre o registro.",
      "Cada Admin escolhe o que recebe no celular em Settings > Notifications.",
    ],
    tips: ["Marcar como lido não resolve o problema: só tira o aviso da lista."],
  },

  // ============================================================ 5. EQUIPE E GESTÃO (ADMIN)
  {
    id: "roster", part: 4, title: "Roster: a escala semanal", who: "admin", imgs: ["18-roster", "18b-rota-novo-turno"], diagram: "rota",
    what: "A escala semanal da equipe por casa: Office (Day e Night), Float e Cleaner. É a base das horas previstas. Porters, Float, Managers e Owners podem ocupar turnos Day e Night; Cleaners ficam na limpeza.",
    steps: [
      "Navegue pelas semanas com as setas.",
      "Clique em New Shift e escolha pessoa, casa, tipo (Office Day, Office Night, Float, Cleaner), dia e horário.",
      "Clique num turno para editá-lo, dividir (Split shift: alguém saiu às 12h e outra pessoa cobre) ou cancelar.",
      "Se faltar gente, o sistema marca \"not covered\" e avisa que a cobertura está abaixo do mínimo.",
      "Clique em Publish week para publicar a semana.",
      "Turnos mudados depois de publicados aparecem como mudança numa coluna extra.",
    ],
    tips: ["Turnos em rascunho (draft) não valem até a semana ser publicada.", "Confira Holidays antes de montar a escala."],
  },
  {
    id: "hours", part: 4, title: "Hours: horas previstas e trabalhadas", who: "admin", imgs: ["20-hours"],
    what: "As horas previstas (Roster) e trabalhadas de cada pessoa, por Day, Week, Fortnight ou Month, com a diferença entre as duas.",
    steps: [
      "Escolha o período nas abas e use as setas ou o Reference day.",
      "Em Shifts to confirm, confira os horários fechados no Handover: Confirm Handover Times ou Use Roster Times.",
      "Work log mostra o detalhe de cada pessoa; New Hours Entry lança horas que faltam.",
      "Export CSV baixa a tabela para a planilha.",
    ],
    tips: ["Quinzena (Fortnight) são 14 dias seguidos a partir do dia de referência."],
  },
  {
    id: "holidays", part: 4, title: "Holidays: férias da equipe", who: "all", imgs: ["21-holidays"],
    what: "O calendário anual de férias da equipe: quem está fora em cada dia. A equipe vê o status do dia sem nomes; o Admin vê os nomes e aprova.",
    steps: [
      "Abra Holidays e veja o ano inteiro. As cores indicam Under review, Approved e Locked dates.",
      "Clique num dia para ver o status (e, no Admin, quem pediu).",
      "New Holiday registra um pedido. O Admin aprova ou recusa.",
      "Lock dates bloqueia datas em que ninguém pode sair.",
    ],
    tips: ["Se as férias de alguém batem com turnos da escala, o sistema avisa (\"clash with Roster shifts\")."],
  },
  {
    id: "purchases", part: 4, title: "Purchases: a lista de compras (Tesco)", who: "admin", imgs: ["19-purchases", "19b-novo-pedido", "19c-pedido"], diagram: "compras",
    what: "A lista de compras do Tesco das duas casas num único pedido. Cada pedido segue um status: Created, Placed, Awaiting Delivery e Delivered.",
    steps: [
      "Clique em New Order e escolha a data da entrega (Delivery). O pedido começa da lista padrão.",
      "Para cada item escolha Buy standard, Buy more, Buy less ou Don't buy, e informe o preço.",
      "O total estimado aparece no topo, com o aviso de itens sem preço.",
      "Mark as placed quando o pedido for feito no site do Tesco; depois Mark as Awaiting Delivery.",
      "Quando a equipe registrar a entrega em Food Delivery, ela aparece em \"Tesco deliveries to link\": escolha o pedido e clique em Link. O pedido vira Delivered e o Handover recebe uma nota.",
      "Em Standard list, o Admin edita os produtos e as quantidades padrão (cada item pode ter o link do Tesco).",
    ],
    tips: ["Os pedidos por status também aparecem em Reports > Purchases."],
  },
  {
    id: "reports", part: 4, title: "Reports: os números do período", who: "admin", imgs: ["22-reports"],
    what: "Números por casa ou das duas juntas: ocupação, presença e conduta, manutenção, serviços, horas e compras.",
    steps: [
      "Escolha o período (Day, Week, Fortnight, Month ou Date range) e o Reference day.",
      "Escolha a casa: Amiens, Connolly ou Both houses.",
      "Escolha a categoria: Occupancy, Presence & conduct, Maintenance, Services, Hours & Roster ou Purchases.",
      "Clique num número para abrir os registros por trás dele.",
      "Print imprime o relatório.",
    ],
    tips: ["Bom para a reunião mensal com a gerência."],
  },
  {
    id: "people", part: 4, title: "People: equipe e contas", who: "admin", imgs: ["23-people", "23b-novo-usuario"],
    what: "O cadastro da equipe e das contas de acesso. Aqui se cria quem entra no sistema.",
    steps: [
      "Team lista a equipe: Staff (Porter ou Float), Cleaner, Manager e Owner. Sign-in accounts lista só quem tem login. Residents leva à lista de moradores.",
      "New User cria uma pessoa nova. Manager, Owner e as contas de casa recebem login e uma senha provisória.",
      "Edit muda o nome; Deactivate desativa (o histórico fica); Reset password gera uma nova senha provisória.",
      "Use Active / Deactivated para ver quem está ou não ativo.",
    ],
    tips: ["Porter e Cleaner não têm login: só as contas de casa e a gestão entram no sistema."],
  },
  {
    id: "audit", part: 4, title: "Audit: o histórico de tudo", who: "admin", imgs: ["24-audit"],
    what: "O histórico de tudo o que foi feito: quem, o que, quando e em qual módulo. Não pode ser alterado nem apagado.",
    steps: [
      "Use a busca e os filtros (módulo, pessoa, ação, período) para achar um fato.",
      "Details mostra o antes e o depois; History mostra o histórico daquele registro.",
      "Profile views registra as aberturas de perfil de morador.",
      "Export CSV guarda ou envia a lista.",
    ],
    tips: ["Quando alguém diz \"eu não fiz isso\", o Audit responde."],
  },

  // ============================================================ 6. CONFIGURAÇÕES
  {
    id: "settings", part: 5, title: "Settings: My account", who: "all", imgs: ["26-settings"],
    what: "A conta de cada pessoa: nome, senha e aparência. Tem cinco abas: My account, Notifications e (Admin) Handover, System e Registers.",
    steps: [
      "Display name muda o nome que aparece nos registros (só o apelido, não o cadastro).",
      "Change password: digite a senha atual e a nova duas vezes (mínimo de 10 caracteres, com letras e números).",
      "Sign out of other devices encerra as outras sessões abertas com a sua conta.",
      "Appearance: escolha Light ou Dark e a tela que abre ao entrar.",
    ],
  },
  {
    id: "settingsnotif", part: 5, title: "Settings: Notifications", who: "admin", imgs: ["26d-settings-notifications"],
    what: "O Admin escolhe o que quer receber no celular. Tudo continua aparecendo na central Notifications; o que você desliga aqui só deixa de tocar no aparelho.",
    steps: [
      "Em Notifications on this device, ligue as notificações neste aparelho. No Android, se estiver bloqueado, abra Site settings e permita notificações.",
      "Em What I receive, ligue ou desligue cada tag do Handover, os tipos de manutenção por prioridade e os avisos de Warning e de geladeira.",
      "As tags marcadas \"Notify by default\" (definidas pelo Admin) já vêm ligadas.",
    ],
    tips: ["Se as notificações atrasam com a tela apagada, desative a economia de bateria do navegador no celular (Samsung: Bateria > Sem restrições)."],
  },
  {
    id: "settingstags", part: 5, title: "Settings: Handover (tags)", who: "admin", imgs: ["26b-settings-handover"],
    what: "As tags que aparecem nas anotações do Handover. Cada uma tem cor, ordem e uma chave Notify by default.",
    steps: [
      "New Tag cria uma tag.",
      "Show liga ou desliga uma tag nas novas anotações (as notas antigas mantêm a tag).",
      "Notify by default define se a tag avisa os Admins.",
      "As setas mudam a ordem; Edit renomeia.",
    ],
  },
  {
    id: "settingssystem", part: 5, title: "Settings: System", who: "admin", imgs: ["26c-settings-system"],
    what: "Os parâmetros do sistema, cada um com o seu botão Save. Cada mudança fica no Audit.",
    steps: [
      "Check-In List times e a janela de tolerância (Check-In window, em minutos).",
      "Shifts: o início do Day (07:00) e do Night (19:00).",
      "Welfare Checks: os horários dos checks de 2 em 2 horas no Handover.",
      "Fridges: a faixa aceita (mínimo e máximo em °C).",
      "Deliveries: quantos dias antes do vencimento avisar.",
      "Maintenance: prazos por prioridade (Urgent, Normal, Low) e o intervalo do lembrete.",
      "Records and alerts: a janela para corrigir registros e o limite mensal de No Shows.",
      "Report codes: por quantos dias um report pode ser reutilizado numa Warning (padrão 7) e se o sistema pede para digitar o código da Warning de novo.",
    ],
    tips: ["A segunda etapa por e-mail dos Admins não aparece aqui de propósito: ela não pode ser desligada por esta tela."],
  },
  {
    id: "structure", part: 5, title: "Settings: Registers (quartos, camas e casas)", who: "admin", imgs: ["25-structure", "25c-registers-rooms", "25d-registers-houses"],
    what: "Os cadastros fixos do sistema: quartos e camas, geladeiras, máquinas de lavar, fornecedores e dados das casas.",
    steps: [
      "Rooms & beds: New Room, Add bed, Rename e Remove room. O X da cama a tira de serviço.",
      "Fridges e Laundry: crie, renomeie ou remova geladeiras e máquinas.",
      "Houses: nome da casa, se tem jantar e lavanderia e o Report prefix (3 letras maiúsculas; só vale para códigos novos).",
      "Quarto ou cama ocupada não pode ser removida: mova o morador primeiro.",
    ],
    tips: ["Remover não apaga o histórico: o item só deixa de aparecer."],
  },
  {
    id: "suppliers", part: 5, title: "Settings: Suppliers", who: "admin", imgs: ["25b-suppliers"],
    what: "A lista de fornecedores que aparece em New Delivery. Cada fornecedor define o que é obrigatório no recebimento.",
    steps: [
      "Abra Settings > Registers > Suppliers.",
      "New Supplier cria um fornecedor. Marque o que é obrigatório: Batch code, Best before, Temperature.",
      "Edit muda as regras; Remove tira o fornecedor da lista (as entregas antigas ficam).",
      "O Tesco aparece como \"Linked to a Purchases order\": as entregas dele se ligam aos pedidos de compra.",
    ],
  },

  // ============================================================ 7. CELULAR, TEMA E DIA A DIA
  {
    id: "house", part: 6, title: "Trocar de casa", who: "admin", imgs: ["27-switch-house"],
    what: "O Admin enxerga as duas casas e escolhe qual está olhando pelo seletor Amiens | Connolly, no topo. A cor do sistema muda conforme a casa (laranja para Amiens, azul para Connolly).",
    steps: ["Clique em Amiens ou Connolly. A lista, os números e as telas passam a mostrar aquela casa.", "Algumas telas têm o seletor próprio (por exemplo, Residents e Warnings)."],
    tips: ["A conta de casa não tem esse seletor: ela só enxerga a própria casa."],
  },
  {
    id: "mobile", part: 6, title: "No celular", who: "all", imgs: ["30-mobile-home", "31-mobile-handover", "32-mobile-room-check"],
    what: "No celular o menu fica numa barra embaixo da tela (Home, Check, Handover, Residents e Menu). As telas se reorganizam em colunas únicas.",
    steps: [
      "Home mostra o dia; Check abre a Check-In List; Handover abre o livro; Residents a lista; Menu tem o resto.",
      "As tabelas viram cartões, um por linha.",
      "Gire o aparelho para ver mais colunas, se precisar.",
    ],
    tips: ["Instale o sistema como aplicativo: Android (Chrome): menu ⋮ > Install app. iPhone (Safari): Compartilhar > Add to Home Screen."],
  },
  {
    id: "dark", part: 6, title: "Tema escuro", who: "all", imgs: ["28-dark"],
    what: "O tema escuro é mais confortável à noite. Troque pela lua no topo ou em Settings > My account > Appearance.",
    steps: ["Clique na lua no topo da tela.", "A escolha fica salva neste aparelho."],
  },
  {
    id: "staffhome", part: 6, title: "A visão da conta de casa", who: "staff", imgs: ["33-staff-home", "34-staff-menu"],
    what: "A conta de casa mostra só a própria casa, sem Roster, Purchases, Hours, Reports, People e Audit, e sem o seletor de casa.",
    steps: ["Entre com o e-mail da casa.", "Use o menu para Check-In List, Seen, Handover, Fridge, Dinner e Laundry.", "Peça ao Admin o que não aparecer."],
  },
];

export const ROTINAS = [
  ["Antes do turno", "Abra a Home, veja o que está pendente e quem está de plantão. Se for Admin, confira Needs attention e Notifications."],
  ["No começo do turno", "No Handover clique em Open shift. Confira se há No Float on shift."],
  ["Durante o turno", "Check-In List nos horários fixos, Welfare Check de 2 em 2 horas no Handover, Seen, Dinner, Fridge, entregas. Tudo o que aconteceu vai para o Handover."],
  ["Se algo sair do normal", "Registre na hora: nota com a tag certa, New Maintenance Request, New Warning ou Cancel Bed. Anote o código que aparecer."],
  ["No fim do turno", "Confira Seen e No Shows, atualize Daily Tasks e clique em Hand Over Shift."],
];

export const FAQ = [
  ["Errei um registro. Posso apagar?", "Registros não se apagam, para manter o histórico. Corrija com uma nova anotação no Handover ou peça ao Admin. Tudo fica no Audit."],
  ["Por que não vejo a outra casa?", "A conta de casa só enxerga a própria casa, de propósito. Somente o Admin troca de casa."],
  ["O botão está cinza e não clica.", "Falta preencher algum campo obrigatório ou o horário ainda não chegou. Leia a mensagem em vermelho abaixo do campo."],
  ["O pop-up do código não fecha.", "É de propósito, nas Warnings: digite o código de novo e clique em Confirm. Se não conseguir, a Warning continua registrada e fica marcada como \"code not confirmed\"."],
  ["Esqueci a senha.", "Peça a um Admin para usar Reset password em People. Você recebe uma senha provisória e escolhe a nova no primeiro acesso."],
  ["Fui desconectado?", "O sistema não desconecta por inatividade. Se acontecer, a sessão pode ter sido encerrada pelo Admin (Sign out of other devices) ou a conta desativada."],
  ["Não recebo notificações no celular.", "Veja Settings > Notifications. No Android, permita notificações do site e tire a restrição de bateria do navegador."],
  ["Um código de report não abre.", "Confira se digitou as 12 posições (3 letras e 9 números) e se tem permissão para ver aquela casa. A busca é em Handover > Report code."],
  ["Posso usar no celular?", "Sim, e pode instalar como aplicativo. O menu fica na barra de baixo."],
];

export const GLOSSARIO = [
  ["Seen", "O residente foi visto pela equipe."],
  ["Not seen", "Não foi visto no horário do check."],
  ["Absence", "Ausência avisada. A cama fica guardada e não vira No Show."],
  ["No Show", "Residente que não foi visto o dia todo e não tem ausência registrada."],
  ["Check-In List", "A conferência de presença nos horários fixos do dia (12:00, 18:00 e 22:00)."],
  ["Welfare Check", "O check de 2 em 2 horas registrado no Handover."],
  ["Cancel Bed", "Decisão de saída do residente, com motivo. O Admin confirma com Confirm Cancellation."],
  ["Handover", "O livro de ocorrências do turno e a passagem de turno."],
  ["Float", "Staff que cobre as duas casas das 12:00 às 24:00."],
  ["Office", "O staff de recepção do turno Day ou Night de cada casa."],
  ["Código de report", "Código único de um registro: casa + data + ordem do dia (por exemplo AMS261130008)."],
  ["Final Warning", "Advertência final (aparece como FW nas listas)."],
  ["Roster", "A escala semanal da equipe."],
  ["PASS ID", "Número do cadastro oficial do morador. Nunca se repete."],
  ["Audit", "O histórico de tudo o que foi feito, por quem e quando."],
  ["Dia operacional", "O dia do sistema: das 07:00 às 07:00, hora de Dublin."],
];

export const PROBLEMAS = [
  ["A tela ficou em branco ou parada", "Recarregue a página (F5, ou puxe a tela para baixo no celular). Se persistir, saia e entre de novo."],
  ["\"Something went wrong. Try again.\"", "Tente de novo. Se a mensagem voltar, anote o horário e avise o Admin."],
  ["Não consigo marcar a Check-In List", "O horário ainda não chegou ou já passou da janela de tolerância. Fale com o Admin."],
  ["O código de uma Warning não confirma", "Digite o código exatamente como aparece (maiúsculas e sem espaços). Use o botão Copy para não errar."],
  ["Não aparece a cama livre ao admitir", "Só camas livres aparecem. Confira no Bed map se a cama foi cancelada ou está fora de serviço."],
  ["O Admin não recebe o código por e-mail", "Espere um minuto e peça de novo; confira o spam. O limite de e-mails é pequeno: se falhar, outro Admin pode gerar um acesso."],
];
