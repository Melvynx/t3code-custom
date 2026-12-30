---
name: sub-chat
description: Lance et pilote les sous-chats T3 Code demandés par l’utilisateur ou nécessaires pour qu’il suive lui-même une mission, comme un montage vidéo ou plusieurs projets en parallèle. Pour les audits, analyses, tests et optimisations internes, utilise les sous-agents locaux.
---

Dans T3 Code, tout chat lancé par un agent est un sous-chat du fil qui le lance. L'app l'affiche toute seule sous son parent, dans n'importe quel projet et sur n'importe quelle machine. Il n'y a ni groupe à créer, ni emoji à mettre, ni nom particulier à donner.

Réserve t3_thread_launch aux fils explicitement demandés et aux missions que l'utilisateur doit lire, suivre ou corriger lui-même. Pour ces fils, n'utilise ni delegate_task, ni fork, ni sous-agent interne. Quand tu répartis le travail interne, confie les audits, analyses, recherches, tests, relectures et optimisations aux sous-agents locaux et synthétise leurs résultats dans ta réponse. Une demande de plusieurs agents suffit pour répartir le travail en interne.

- Choisis d'abord le projet de chaque mission : celui dont le dossier contient les fichiers à modifier (t3_project_list, avec environmentId pour une autre machine), pas celui du fil courant par défaut. Si aucun projet ne correspond, dis-le avant de créer.
- Lance un fil par mission demandée, tous à la suite avant d'attendre : t3_thread_launch avec title court, projectId, environmentId si c'est une autre machine, workspaceStrategy {"type": "root"} et la consigne complète dans message. N'utilise pas create_threads : il crée toujours dans le projet du fil courant.
- Les fils partagent le dossier, pas l'historique. Écris une consigne autonome, sépare les fichiers modifiés, respecte les autorisations et ne transmets aucun secret.
- Termine chaque consigne par ce bloc, rempli :

  > Contexte : tu es un sous-chat, un vrai fil T3 Code créé par « <titre du parent> » (threadId <id>, environmentId <id>). Fais ta mission ici et termine par ton résultat dans ce fil. Ton parent le lit. Réserve les sous-chats aux fils demandés ou que l'utilisateur doit suivre lui-même. Pour eux, utilise t3_thread_launch avec title, projectId du dossier concerné, workspaceStrategy {"type": "root"} et sa consigne dans message, terminée par ce même bloc, où tu es le parent. Pour les travaux internes délégués, utilise des sous-agents locaux.

- Un sous-chat s'affiche sous le fil qui a fait l'appel. Pour un petit-enfant, demande donc au sous-chat parent de le créer.
- Pour relancer un sous-chat, retrouve son threadId avec t3_thread_list et utilise t3_thread_send sur ce même fil, même s'il travaille encore (queue si le message doit attendre le tour suivant). Ne crée pas de doublon. Pour une consultation seule, utilise t3_thread_read.
- Suis chaque fil avec t3_thread_wait, puis lis sa réponse avec t3_thread_read (avec environmentId sur une autre machine). Donne une synthèse et les liens natifs fournis par T3.
- Si les outils manquent, indique d'ouvrir la demande dans T3 Code.
