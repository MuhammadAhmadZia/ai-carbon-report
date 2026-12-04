import { averageIntensity } from '@tgwf/co2';

// Cloud regions to ISO 3166-1 alpha-3 country codes, for location-based grid intensity.
// Country averages hide big differences inside large countries (Virginia vs Oregon, for example).
export const REGION_COUNTRY = {
  // AWS
  'us-east-1': 'USA', 'us-east-2': 'USA', 'us-west-1': 'USA', 'us-west-2': 'USA', 'us-gov-west-1': 'USA', 'us-gov-east-1': 'USA',
  'ca-central-1': 'CAN', 'ca-west-1': 'CAN', 'sa-east-1': 'BRA', 'mx-central-1': 'MEX',
  'eu-west-1': 'IRL', 'eu-west-2': 'GBR', 'eu-west-3': 'FRA', 'eu-central-1': 'DEU', 'eu-central-2': 'CHE', 'eu-north-1': 'SWE', 'eu-south-1': 'ITA', 'eu-south-2': 'ESP',
  'me-south-1': 'BHR', 'me-central-1': 'ARE', 'il-central-1': 'ISR', 'af-south-1': 'ZAF',
  'ap-south-1': 'IND', 'ap-south-2': 'IND', 'ap-northeast-1': 'JPN', 'ap-northeast-3': 'JPN', 'ap-northeast-2': 'KOR', 'ap-southeast-1': 'SGP', 'ap-southeast-2': 'AUS', 'ap-southeast-3': 'IDN', 'ap-southeast-4': 'AUS', 'ap-southeast-5': 'MYS', 'ap-east-1': 'HKG',
  // Google Cloud
  'us-central1': 'USA', 'us-east1': 'USA', 'us-east4': 'USA', 'us-east5': 'USA', 'us-south1': 'USA', 'us-west1': 'USA', 'us-west2': 'USA', 'us-west3': 'USA', 'us-west4': 'USA',
  'northamerica-northeast1': 'CAN', 'northamerica-northeast2': 'CAN', 'southamerica-east1': 'BRA', 'southamerica-west1': 'CHL',
  'europe-west1': 'BEL', 'europe-west2': 'GBR', 'europe-west3': 'DEU', 'europe-west4': 'NLD', 'europe-west6': 'CHE', 'europe-west8': 'ITA', 'europe-west9': 'FRA', 'europe-west10': 'DEU', 'europe-west12': 'ITA',
  'europe-north1': 'FIN', 'europe-central2': 'POL', 'europe-southwest1': 'ESP',
  'me-central1': 'QAT', 'me-central2': 'SAU', 'me-west1': 'ISR', 'africa-south1': 'ZAF',
  'asia-south1': 'IND', 'asia-south2': 'IND', 'asia-east1': 'TWN', 'asia-east2': 'HKG', 'asia-northeast1': 'JPN', 'asia-northeast2': 'JPN', 'asia-northeast3': 'KOR', 'asia-southeast1': 'SGP', 'asia-southeast2': 'IDN', 'australia-southeast1': 'AUS', 'australia-southeast2': 'AUS',
  // Azure
  eastus: 'USA', eastus2: 'USA', centralus: 'USA', northcentralus: 'USA', southcentralus: 'USA', westus: 'USA', westus2: 'USA', westus3: 'USA', westcentralus: 'USA',
  canadacentral: 'CAN', canadaeast: 'CAN', brazilsouth: 'BRA',
  northeurope: 'IRL', westeurope: 'NLD', uksouth: 'GBR', ukwest: 'GBR', francecentral: 'FRA', germanywestcentral: 'DEU', swedencentral: 'SWE', switzerlandnorth: 'CHE', norwayeast: 'NOR', polandcentral: 'POL', italynorth: 'ITA', spaincentral: 'ESP',
  uaenorth: 'ARE', qatarcentral: 'QAT', israelcentral: 'ISR', southafricanorth: 'ZAF',
  centralindia: 'IND', southindia: 'IND', japaneast: 'JPN', japanwest: 'JPN', koreacentral: 'KOR', southeastasia: 'SGP', eastasia: 'HKG', australiaeast: 'AUS', australiasoutheast: 'AUS',
};

/**
 * Grid intensity in gCO2e per kWh.
 * @param {string|number} where  a number (g/kWh), an ISO alpha-3 country code (USA, IRL, PAK), a region
 *   name such as WORLD or EU, or a cloud region (us-east-1, europe-west4, swedencentral)
 * @returns {{gPerKwh: number, area: string, source: string}}
 */
export function gridIntensity(where = 'WORLD') {
  if (typeof where === 'number' || /^\d+(\.\d+)?$/.test(String(where))) {
    const v = Number(where);
    if (!(v >= 0 && v < 2000)) throw new Error(`Grid intensity ${where} g/kWh is out of range`);
    return { gPerKwh: v, area: 'custom', source: 'your figure' };
  }
  const key = String(where).trim();
  const region = REGION_COUNTRY[key.toLowerCase()];
  const code = region || key.toUpperCase();
  const v = averageIntensity.data[code];
  if (typeof v !== 'number') throw new Error(`Unknown grid "${where}". Use a number in g/kWh, an ISO 3166-1 alpha-3 code (USA, IRL, DEU, PAK) or a cloud region (us-east-1, europe-west4).`);
  return { gPerKwh: v, area: region ? `${code} (${key})` : code, source: 'ember' };
}
