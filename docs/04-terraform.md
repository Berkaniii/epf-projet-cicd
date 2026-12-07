Quelles ressources sont déclarées ?

8 ressources sont déclarées dans main.tf :

docker_network.app : réseau privé Docker

random_password.db : génère un mot de passe aléatoire de 20 caractères

docker_image.postgres, docker_image.app (construite localement depuis ../..), et docker_image.nginx

docker_container.db : base PostgreSQL (dépend du réseau, de l'image Postgres et du mot de passe)

docker_container.web[0..N] : N conteneurs de l'application (dépendent du réseau, de l'image app, de l'URL de la BDD et de docker_container.db via depends_on)

docker_container.lb : load balancer Nginx (dépend du réseau, de l'image Nginx et des conteneurs web via depends_on)

Graphe de dépendances :

terraform graph
digraph G {
  rankdir = "RL";
  node [shape = rect, fontname = "sans-serif"];
  "docker_container.db" [label="docker_container.db"];
  "docker_container.lb" [label="docker_container.lb"];
  "docker_container.web" [label="docker_container.web"];
  "docker_image.app" [label="docker_image.app"];
  "docker_image.nginx" [label="docker_image.nginx"];
  "docker_image.postgres" [label="docker_image.postgres"];
  "docker_network.app" [label="docker_network.app"];
  "random_password.db" [label="random_password.db"];
  "docker_container.db" -> "docker_image.postgres";
  "docker_container.db" -> "docker_network.app";
  "docker_container.db" -> "random_password.db";
  "docker_container.lb" -> "docker_container.web";
  "docker_container.lb" -> "docker_image.nginx";
  "docker_container.web" -> "docker_container.db";
  "docker_container.web" -> "docker_image.app";
}

[docker_network.app]   [random_password.db]   [docker_image.postgres]
           │                      │                       │
           └──────────────────────┼───────────────────────┘
                                  ▼
                       [docker_container.db]
                                  │
       ┌──────────────────────────┼───────────────────────┐
       ▼                          ▼                       ▼
[docker_image.app] ──► [docker_container.web[0..n]] ◄── [docker_network.app]
                                  │
                                  ▼
[docker_image.nginx] ──► [docker_container.lb] ◄─────── [docker_network.app]


Comment le nombre de serveurs web est-il paramétré ? Comment Nginx connaît-il leurs noms ?

Le nombre de serveurs est piloté par la variable web_count (par défaut 2, validée entre 1 et 5)

La variable locale local.web_names génère la liste des noms

Nginx les récupère dynamiquement


Où est le mot de passe de la base ? Pourquoi n'est-il pas dans le code ? Où finira-t-il ?

Il est généré dynamiquement à l'exécution par la ressource random_password.db

Il n'est pas écrit en dur dans les fichiers .tf pour des raisons de sécurité

Il finira stocké en clair dans le fichier d'état local terraform.tfstate



Apply complete! Resources: 9 added, 0 changed, 0 destroyed.

docker ps
CONTAINER ID   IMAGE          COMMAND                  CREATED          STATUS                    PORTS                  NAMES
b61d4da270bf   a15fa4cce690   "docker-entrypoint.s…"   2 minutes ago    Up 2 minutes (healthy)    3000/tcp               epf-web-2
5285baba188f   a15fa4cce690   "docker-entrypoint.s…"   2 minutes ago    Up 2 minutes (healthy)    3000/tcp               epf-web-1
6de00f9a6ab3   65645c7bb6a0   "/docker-entrypoint.…"   12 minutes ago   Up 12 minutes             0.0.0.0:8080->80/tcp   epf-lb
440e26c8c26c   f2f98726820d   "docker-entrypoint.s…"   12 minutes ago   Up 12 minutes (healthy)   5432/tcp               epf-db
fifa2@PC-PORTABLE-SLIM:~/epf-projet-cicd/epf-projet-cicd/infra/terraform$ terraform state list
*docker_container.db
docker_container.lb
docker_container.web[0]
docker_container.web[1]
docker_image.app
docker_image.nginx
docker_image.postgres
docker_network.app
random_password.db

## Étape 2 — Déploiement initial
- **Plan initial** : `Plan: 9 to add, 0 to change, 0 to destroy.`
- **Durée de création** : ~62 secondes.
- **Outputs** : `lb_url = "http://localhost:8080"`, `web_instances = ["epf-web-1", "epf-web-2"]`.
- **Load balancing** : après ajout de `hostname: os.hostname()` dans `/health`, les requêtes alternent entre `b61d4da270bf` et `5285baba188f`.

## Étape 3 — Mise à jour de l'infrastructure
- **`web_count = 3`** : `Plan: 2 to add, 0 to change, 1 to destroy.` Terraform ajoute `epf-web-3` (`19c7653e3ae2`) et remplace `epf-lb` pour mettre à jour `/etc/nginx/nginx.conf`. Les requêtes alternent désormais entre 3 hôtes.
- **`app_env = "production"`** : Terraform effectue un remplacement (`-/+`) des 3 conteneurs `web[0..2]` car les variables d'environnement d'un conteneur Docker sont immuables après sa création (`env # forces replacement`). `/health` retourne `"env":"production"`.

## Étape 4 — Environnements `.tfvars` et idempotence
- Création de `staging.tfvars` (`web_count = 1`, `app_env = "staging"`, `lb_port = 8081`) et `prod.tfvars` (`web_count = 3`, `app_env = "production"`, `lb_port = 8080`).
- **Idempotence** : relancer `terraform plan -var-file="prod.tfvars"` après un `apply` affiche `No changes. Your infrastructure matches the configuration.`

## Étape 5 — Nettoyage (`terraform destroy`)
- **Ressources détruites** : `Destroy complete! Resources: 10 destroyed.`
- **État Docker après destruction** : `docker ps -a` est vide ; dans `docker images`, `postgres` et `nginx` ont été supprimées mais `epf-app:tf` est conservée grâce à `keep_locally = true` dans `main.tf`.
EOF