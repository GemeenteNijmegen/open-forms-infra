# Security group op naam opzoeken

Alleen voor CloudFormation: zoekt tijdens de deploy het ID op van een security group die buiten deze stack bestaat, op naam en VPC. Daarna draait er niets meer.

Nu gebruikt voor CloudFront-VPCOrigins-Service-SG. Die groep maakt AWS zelf aan bij de eerste CloudFront VPC origin in de VPC, met een ID dat je vooraf niet weet. ServiceLoadBalancer.allowCloudFront(distribution) laat het opzoeken wachten op elke distributie en zet één regel op 443 op de security group van de loadbalancer.

In de console herkenbaar aan het construct-ID cfn-cloudfront-sg in de namen, het type Custom::SecurityGroupByName, de tag Component cloudformation-custom-resource en de description van de Lambda. Twee Lambda's (handler en provider) met één loggroep.

Bestaat de groep niet, dan faalt de deploy met "Security group <naam> not found in VPC <id>". Het opzoeken draait alleen opnieuw als naam of VPC verandert. Bij het verwijderen gebeurt niets: de groep is niet van deze stack.
