# open-forms-infra

Development-infrastructuur voor Open Formulieren van Gemeente Nijmegen.
Eén pipeline deployt vanaf main alleen naar het AWS development-account; de repo is niet bedoeld voor andere omgevingen.

## Opbouw

![Opbouw: Route 53, CloudFront per service, interne loadbalancer, ECS per service en gedeelde RDS, Redis en EFS](docs/open-forms-services-in-aws.drawio.png)

Elke Open Forms-service krijgt een eigen CloudFront-distributie op een eigen subdomein, een eigen database op de gedeelde RDS, twee Redis-databases en eigen mappen op EFS. De services staan in src/configuration/developmentConfiguration.ts.
