# Bedrijfstijden

Zet buiten de bedrijfstijden alle ECS-services van het cluster op 0 en zet ze binnen de bedrijfstijden terug op het aantal van daarvoor. Aan met containerOperationalHours in de configuratie; development draait maandag tot en met vrijdag van 8 tot 19 uur (Europe/Amsterdam). Met weekdaysOnly is het op zaterdag en zondag de hele dag buiten de uren: de services stoppen vrijdag om 19:05 en starten maandag om 08:05.

Een Lambda draait elk uur op minuut 5, dus de services gaan om 08:05 aan en om 19:05 uit. Bij het stoppen bewaart hij het aantal taken per service in een DynamoDB-tabel. Staan daar al aantallen, dan doet hij buiten de uren niets. Een service die je buiten de uren zelf start, blijft dus draaien tot de volgende start en stop, in het weekend tot maandag 08:05 en daarna tot 19:05. Een deploy buiten de uren kan de services weer aanzetten; ze draaien dan tot de volgende stop.

## Buiten de uren starten

Met de AWS CLI, alle services in het cluster op 1:

```sh
CLUSTER=$(aws ecs list-clusters --query "clusterArns[?contains(@, 'open-forms-infra-stack')] | [0]" --output text); for SERVICE in $(aws ecs list-services --cluster "$CLUSTER" --query 'serviceArns' --output text); do aws ecs update-service --cluster "$CLUSTER" --service "$SERVICE" --desired-count 1 --query 'service.serviceName' --output text; done
```

In de console: ECS, het cluster, tabblad Services, per service Update service en Desired tasks op 1.
