---
name: sub-chat
description: Lance et pilote des sub-chats (sous-chats) de T3 Code, de vrais fils affichés sous le fil qui les a créés. À utiliser chaque fois que tu vas lancer un chat, un fil ou confier une mission à un autre agent dans T3 Code, et dès que l'utilisateur parle de sub-chat, de subchat ou de sous-chat, même s'il ne tape pas /sub-chat, pour en lancer, en relancer un, lui écrire ou lire sa réponse.
---

Dans T3 Code, tout chat lancé par un agent est un sous-chat du fil qui le lance. L'app l'affiche toute seule sous son parent, dans n'importe quel projet et sur n'importe quelle machine. Il n'y a ni groupe à créer, ni emoji à mettre, ni nom particulier à donner.

Pour une mission que l'utilisateur peut vouloir ouvrir, suivre ou corriger, lance toujours un sous-chat avec t3_thread_launch. N'utilise ni delegate_task (son fil disparaît de la barre latérale dès qu'il a rendu son résultat), ni un fork, ni un sous-agent interne. Un sous-agent interne reste possible pour une recherche ou une relecture courte dont toi seul lis le résultat. Les outils sont ceux de T3 Code, disponibles via la recherche d'outils si nécessaire.

- Choisis d'abord le projet de chaque mission : celui dont le dossier contient les fichiers à modifier (t3_project_list, avec environmentId pour une autre machine), pas celui du fil courant par défaut. Si aucun projet ne correspond, dis-le avant de créer.
- Lance un fil par mission demandée, tous à la suite avant d'attendre : t3_thread_launch avec title court, projectId, environmentId si c'est une autre machine, workspaceStrategy {"type": "root"} et la consigne complète dans message. N'utilise pas create_threads : il crée toujours dans le projet du fil courant.
- Les fils partagent le dossier, pas l'historique. Écris une consigne autonome, sépare les fichiers modifiés, respecte les autorisations et ne transmets aucun secret.
- Termine chaque consigne par ce bloc, rempli :

  > Contexte : tu es un sous-chat, un vrai fil T3 Code créé par « <titre du parent> » (threadId <id>, environmentId <id>). Fais ta mission ici et termine par ton résultat dans ce fil : ton parent le lit. Crée un autre sous-chat seulement si ta mission ou l'utilisateur le demande, jamais un sous-agent interne à la place : t3_thread_launch avec title, projectId du dossier concerné, workspaceStrategy {"type": "root"} et sa consigne dans message, terminée par ce même bloc, où tu es le parent.

- Un sous-chat s'affiche sous le fil qui a fait l'appel. Pour un petit-enfant, demande donc au sous-chat parent de le créer.
- Pour relancer un sous-chat, retrouve son threadId avec t3_thread_list et utilise t3_thread_send sur ce même fil, même s'il travaille encore (queue si le message doit attendre le tour suivant). Ne crée pas de doublon. Pour une consultation seule, utilise t3_thread_read.
- Suis chaque fil avec t3_thread_wait, puis lis sa réponse avec t3_thread_read (avec environmentId sur une autre machine). Donne une synthèse et les liens natifs fournis par T3.
- Si les outils manquent, indique d'ouvrir la demande dans T3 Code.
