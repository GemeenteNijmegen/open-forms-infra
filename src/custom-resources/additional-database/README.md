# Database per Open Forms-service

Elke service krijgt een eigen database en een eigen databasegebruiker op de gedeelde RDS-instance. CloudFormation regelt dat tijdens de deploy via een custom resource.

## Wat er staat

```mermaid
flowchart LR
  A[Service stable] --> P[Database-provider<br/>1 voor alle services]
  B[Service x] --> P
  P --> DB[(RDS<br/>open_forms_stable<br/>open_forms_x)]
```

De provider logt in met het adminsecret van de database. Elke service heeft een eigen secret met de naam en het wachtwoord van zijn databasegebruiker; dat secret gebruikt Open Forms later ook. De provider bestaat uit twee Lambda's met samen één loggroep.

## Wat er gebeurt bij een deploy

### Service toegevoegd

```mermaid
sequenceDiagram
  participant CF as CloudFormation
  participant P as Database-provider
  participant SM as Secrets Manager
  participant DB as RDS
  CF->>P: Service x is nieuw
  P->>SM: Haal gegevens van admin en van gebruiker x
  P->>DB: Maak gebruiker x, of zet zijn wachtwoord gelijk aan het secret
  alt database bestaat nog niet
    P->>DB: Maak database open_forms_x
  else database bestaat al
    Note over P,DB: Niets aanmaken, bestaande database overnemen
  end
  P->>DB: Zet rechten van gebruiker x
  P->>CF: Klaar, of foutmelding en de deploy rolt terug
```

### Service verwijderd

Disposable services zijn er om met opzet kort te leven, bijvoorbeeld om een nieuwe versie een paar dagen te proberen. Haal je ze uit de configuratie, dan ruimt de deploy ook hun database op, zonder handwerk.

Of de database weg mag, staat per service in de configuratie (developmentConfiguration.ts):

```ts
{ id: 'stable' },                                                // niet disposable: blijft altijd
{ id: 'test-a', disposable: {} },                                // wordt weggegooid
{ id: 'test-b', disposable: { dropDatabaseOnRemoval: false } },  // blijft
```

```mermaid
sequenceDiagram
  participant CF as CloudFormation
  participant P as Database-provider
  participant DB as RDS
  CF->>P: Service x is weg
  alt niet disposable (zoals stable), of in configuratie dropDatabaseOnRemoval: false
    Note over P,DB: Niets weggooien, database en gebruiker blijven
  else disposable (standaard)
    P->>DB: Verbreek open verbindingen
    P->>DB: Gooi database open_forms_x en gebruiker x weg
  end
  P->>CF: Klaar, of foutmelding en de deploy rolt terug
```

De foutmelding staat in de events van de stack en in de loggroep van de provider, met de database en de stap die misging. Meer zien? Zet POWERTOOLS_LOG_LEVEL van de handler-Lambda tijdelijk op TRACE: dan logt hij het hele event en elke SQL-opdracht, zonder wachtwoorden. De volgende deploy zet hem terug op INFO.

## Wanneer draait het

| Wat verandert | Wat gebeurt er |
|---|---|
| Service toegevoegd | Database en gebruiker aangemaakt. Bestaan ze al, dan worden ze overgenomen |
| Service verwijderd | Stable: database blijft. Disposable: database en gebruiker weg, tenzij in de configuratie disposable: { dropDatabaseOnRemoval: false } staat |
| Code van de handler | Niets voor bestaande databases |
| revision gewijzigd | Handler draait opnieuw, bijvoorbeeld als een database met de hand is weggegooid. Veilig: er wordt niets weggegooid |
| Databasenaam gewijzigd | Nieuwe database aangemaakt. De oude volgt RemovalPolicy, dus bij disposable weg |

## Goed om te weten

- Eén provider voor alle services, niet één per database. Daardoor blijven het 2 Lambda's en 1 loggroep, hoeveel services er ook komen.
- Databases worden na elkaar aangemaakt. Tegelijk aanmaken kan mislukken.
- Mislukt het aanmaken, dan verwijdert de rollback niets.
- Lukt het aanmaken van een disposable database maar faalt daarna iets anders in de deploy, dan gooit de rollback de database weer weg. Ook een bestaande die net was overgenomen.
- De databasenaam komt uit de service-ID, zie ServiceId in src/shared. Een ongeldige of dubbele ID stopt de synth met een melding.
- Hernoem na de deploy geen constructs op het pad van een database: database-provider, provider, services en database. CloudFormation ziet dat als een nieuwe resource. Het maakt de nieuwe aan, die de bestaande database overneemt, en verwijdert daarna de oude. Bij een disposable service gooit dat verwijderen de database weg; bij stable gebeurt er niets.
