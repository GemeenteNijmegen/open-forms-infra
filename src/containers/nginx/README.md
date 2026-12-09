# nginx voor Open Forms

Elke Open Forms-service heeft een nginx-container naast web. De loadbalancer praat met nginx, nginx stuurt door naar Open Forms. nginx is er voor de privébestanden: Open Forms controleert of iemand een bestand mag zien en laat nginx het daarna versturen. Upstream ondersteunt daarvoor alleen nginx. Static files en publieke media levert Open Forms zelf (uwsgi).

## Hoe de configuratie erin komt

De configuratie staat in default.conf in deze map. CDK leest het bestand bij de synth en geeft het als omgevingsvariabele aan de container. Bij het starten schrijft de container het naar /etc/nginx/conf.d/default.conf en start nginx. Zo is er geen eigen image nodig en hoeft de pipeline geen Docker-images te bouwen.

Dit is veilig: er staan geen wachtwoorden of sleutels in, alleen routes, paden en uploadlimieten. Het is vrijwel hetzelfde als het voorbeeld dat Open Forms zelf publiceert. Wie de taakdefinitie in de console kan bekijken, ziet alleen die regels.

/_health/ beantwoordt nginx zelf, voor de loadbalancer. De health checks van Open Forms onder /_healthz/ zijn van buiten niet bereikbaar.

Wordt de configuratie complexer, bijvoorbeeld meerdere bestanden of eigen scripts, dan kan het alsnog een eigen image worden met een Dockerfile in deze map. default.conf blijft dan hetzelfde.

## Testen

```sh
docker run --rm -v "$PWD/default.conf:/etc/nginx/conf.d/default.conf:ro" public.ecr.aws/nginx/nginx-unprivileged:1.30.8-alpine nginx -t
```
