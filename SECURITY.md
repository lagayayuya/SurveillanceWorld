# Sécurité

Vous avez trouvé une faille ? Merci de la signaler **en privé**, pas dans un ticket public.

- De préférence par le signalement privé de GitHub : onglet « Security », puis « Report a
  vulnerability ».
- Sinon, par courriel à l'adresse de contact indiquée sur la page « Mentions légales » du
  site.

Décrivez ce qui est touché, comment le reproduire et l'effet possible. N'accédez pas aux
données d'autres personnes au-delà de ce qui suffit à le montrer, et ne dégradez pas le
service.

## Les clés d'accès de l'équipe

Un membre de l'équipe peut ajouter à son compte une clé d'accès (empreinte, visage ou code de
l'appareil : WebAuthn), dans « réglages ». Dès la première, son mot de passe seul n'ouvre plus la
page d'équipe et ne confirme plus les gestes graves. Le site garde la partie publique de la clé, son
compteur, le nom que la personne lui donne et deux jours (ajoutée, utilisée) ; rien de l'appareil,
ni adresse, ni heure.

**Clé perdue.** S'il en reste une autre : entrer avec elle et retirer la perdue. Sinon, sur le
serveur, à côté des autres commandes des comptes :

    python -m lacarte.api.accounts forget-keys PSEUDONYME

Toutes les clés du compte sont oubliées, ses sessions fermées, et le geste noté dans le journal ; le
mot de passe seul suffit de nouveau, jusqu'à la prochaine clé. Si l'appareil a pu être volé, changer
aussi le mot de passe (`reset-password`).

## Délais

Le projet est tenu bénévolement : aucun délai de réponse n'est promis, mais chaque
signalement est lu.
