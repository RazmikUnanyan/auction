// prisma/seed-market-comps.ts
//
// Загружает реальные рыночные компы (розничная цена продажи vs MMR) в таблицу
// MarketComp. Используется как точка истины для пресета "Флипер" при оценке
// targetPrice в /api/analyze. Запуск: npx tsx prisma/seed-market-comps.ts
// (или добавь вызов seedMarketComps() в основной prisma/seed.ts)

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const COMPS = [
    {
        "year": 2016,
        "make": "FORD",
        "model": "EXPLORER",
        "trim": "4WD V6 3.5L SPORT",
        "price": 7400,
        "vin": "1FM5K8GTXGGD26111",
        "mileage": 160000,
        "mmr": 4400,
        "color": "white",
        "location": "Houston"
    },
    {
        "year": 2015,
        "make": "GMC",
        "model": "ACADIA",
        "trim": "FWD SLT-2 3.6L V6",
        "price": 4900,
        "vin": "1GKKRSKDXFJ205925",
        "mileage": 160000,
        "mmr": 2625,
        "color": "red",
        "location": "Houston"
    },
    {
        "year": 2014,
        "make": "SUBARU",
        "model": "FORESTER",
        "trim": "2.5I LIMITED",
        "price": 5700,
        "vin": "JF2SJAHC3EH529883",
        "mileage": 150000,
        "mmr": 3500,
        "color": "white",
        "location": "Houston"
    },
    {
        "year": 2019,
        "make": "NISSAN",
        "model": "KICKS",
        "trim": "SV",
        "price": 7800,
        "vin": "3N1CP5CU2KL507737",
        "mileage": 120000,
        "mmr": 3775,
        "color": "red",
        "location": "Houston"
    },
    {
        "year": 2016,
        "make": "CHEVROLET",
        "model": "TRAVERSE",
        "trim": "LT 3.6L V6",
        "price": 5600,
        "vin": "1GNKRHKD7GJ113825",
        "mileage": 130000,
        "mmr": 2950,
        "color": "white",
        "location": "Houston"
    },
    {
        "year": 2015,
        "make": "CHEVROLET",
        "model": "SUBURBAN",
        "trim": "2WD FFV LT 5.3L V8",
        "price": 10400,
        "vin": "1GNSCJKC7FR147120",
        "mileage": 170000,
        "mmr": 6000,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2015,
        "make": "JEEP",
        "model": "CHEROKEE",
        "trim": "LATITUDE 2.4L",
        "price": 5900,
        "vin": "1C4PJLCB9FW671473",
        "mileage": 130000,
        "mmr": 3675,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2018,
        "make": "DODGE",
        "model": "JOURNEY",
        "trim": "FWD 4C SE",
        "price": 5900,
        "vin": "3C4PDCAB1JT528803",
        "mileage": 90000,
        "mmr": 4525,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2018,
        "make": "FORD",
        "model": "FOCUS",
        "trim": "FWD 4C FFV S 2.0L",
        "price": 4200,
        "vin": "1FADP3E26JL229085",
        "mileage": 140000,
        "mmr": 1300,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2014,
        "make": "JEEP",
        "model": "GRAND CHEROKEE",
        "trim": "4WD LIMITED 3.6L V6",
        "price": 6900,
        "vin": "1C4RJFBG3EC249349",
        "mileage": 170000,
        "mmr": 3775,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "NISSAN",
        "model": "SENTRA",
        "trim": "SV 1.8L",
        "price": 4300,
        "vin": "3N1AB7AP5HY328568",
        "mileage": 140000,
        "mmr": 1550,
        "color": "red",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "KIA",
        "model": "SEDONA",
        "trim": "LX 3.3L V6",
        "price": 5900,
        "vin": "KNDMB5C18H6321256",
        "mileage": 150000,
        "mmr": 2775,
        "color": "white",
        "location": "Houston"
    },
    {
        "year": 2019,
        "make": "DODGE",
        "model": "JOURNEY",
        "trim": "FWD 4C SE",
        "price": 4900,
        "vin": "3C4PDCBB0KT860344",
        "mileage": 140000,
        "mmr": 3175,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "LINCOLN",
        "model": "MKC",
        "trim": "FWD PREMIERE",
        "price": 5900,
        "vin": "5LMCJ1C95HUL71615",
        "mileage": 150000,
        "mmr": 3425,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2019,
        "make": "FORD",
        "model": "ESCAPE",
        "trim": "S 2.5L",
        "price": 5900,
        "vin": "1FMCU0F77KUA23725",
        "mileage": 140000,
        "mmr": 2500,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2016,
        "make": "VOLVO",
        "model": "S60",
        "trim": "FWD 4C T5 INSCRIPTION PLATINUM",
        "price": 5900,
        "vin": "LYV402FM0GB105593",
        "mileage": 120000,
        "mmr": 4650,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2014,
        "make": "INFINITI",
        "model": "QX80",
        "trim": "2WD 5.6L V8",
        "price": 7500,
        "vin": "JN8AZ2NF6E9553620",
        "mileage": 190000,
        "mmr": 2425,
        "color": "white",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "NISSAN",
        "model": "ROGUE SPORT",
        "trim": "FWD S 2.0L",
        "price": 6300,
        "vin": "JN1BJ1CP6HW020379",
        "mileage": 140000,
        "mmr": 3225,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2015,
        "make": "CHEVROLET",
        "model": "EQUINOX",
        "trim": "AWD 4C LT 2.4L",
        "price": 4200,
        "vin": "2GNFLGEK8F6168934",
        "mileage": 140000,
        "mmr": 2275,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2019,
        "make": "FORD",
        "model": "ESCAPE",
        "trim": "SE",
        "price": 5900,
        "vin": "1FMCU0GD7KUA70984",
        "mileage": 120000,
        "mmr": 3950,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2014,
        "make": "NISSAN",
        "model": "PATHFINDER",
        "trim": "SL 3.5L V6",
        "price": 4200,
        "vin": "5N1AR2MN7EC673588",
        "mileage": 180000,
        "mmr": 1575,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2016,
        "make": "FORD",
        "model": "EXPLORER",
        "trim": "FWD XLT",
        "price": 6800,
        "vin": "1FM5K7DH7GGC85172",
        "mileage": 169000,
        "mmr": 2825,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2014,
        "make": "FORD",
        "model": "ESCAPE",
        "trim": "S 2.5L",
        "price": 4900,
        "vin": "1FMCU0F7XEUB28733",
        "mileage": 100000,
        "mmr": 3100,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2016,
        "make": "KIA",
        "model": "SORENTO",
        "trim": "LX 2.4L AWD",
        "price": 7500,
        "vin": "5XYPGDA37GG059058",
        "mileage": 110000,
        "mmr": 4550,
        "color": "blue",
        "location": "Houston"
    },
    {
        "year": 2015,
        "make": "FORD",
        "model": "ESCAPE",
        "trim": "SE 2.5L",
        "price": 4600,
        "vin": "1FMCU0G78FUB61519",
        "mileage": 150000,
        "mmr": 1950,
        "color": "white",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "KIA",
        "model": "SPORTAGE",
        "trim": "LX 2.4L",
        "price": 5900,
        "vin": "KNDPM3AC8H7225119",
        "mileage": 120000,
        "mmr": 4275,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "HYUNDAI",
        "model": "SANTA FE",
        "trim": "FWD LIMITED ULTIMATE 3.3L V6",
        "price": 7900,
        "vin": "KM8SR4HF5HU218580",
        "mileage": 150000,
        "mmr": 4375,
        "color": "white",
        "location": "Houston"
    },
    {
        "year": 2019,
        "make": "FORD",
        "model": "ESCAPE",
        "trim": "SE",
        "price": 6800,
        "vin": "1FMCU9GD2KUB54456",
        "mileage": 110000,
        "mmr": 5000,
        "color": "blue",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "NISSAN",
        "model": "ROGUE SPORT",
        "trim": "FWD SV 2.0L",
        "price": 5900,
        "vin": "JN1BJ1CP2HW017639",
        "mileage": 139000,
        "mmr": 3500,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2015,
        "make": "LAND ROVER",
        "model": "DISCOVERY SPORT",
        "trim": "SE 2L",
        "price": 6400,
        "vin": "SALCP2BG5FH515321",
        "mileage": 100000,
        "mmr": 3125,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2018,
        "make": "DODGE",
        "model": "GRAND CARAVAN",
        "trim": "SE 3.6L V6",
        "price": 4600,
        "vin": "2C4RDGBG0JR187911",
        "mileage": 170000,
        "mmr": 3800,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2014,
        "make": "FORD",
        "model": "EDGE",
        "trim": "SPORT 3.7L V6",
        "price": 5900,
        "vin": "2FMDK3AKXEBA16978",
        "mileage": 160000,
        "mmr": 2725,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2015,
        "make": "KIA",
        "model": "SEDONA",
        "trim": "SX 3.3L V6",
        "price": 6300,
        "vin": "KNDMC5C13F6036118",
        "mileage": 120000,
        "mmr": 4525,
        "color": "red",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "BUICK",
        "model": "ENCLAVE",
        "trim": "LEATHER 3.6L V6",
        "price": 5900,
        "vin": "5GAKRBKD0HJ136887",
        "mileage": 160000,
        "mmr": 4225,
        "color": "blue",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "NISSAN",
        "model": "PATHFINDER",
        "trim": "SV 3.5L V6",
        "price": 5900,
        "vin": "5N1DR2MM3HC611548",
        "mileage": 140000,
        "mmr": 1925,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2021,
        "make": "NISSAN",
        "model": "VERSA",
        "trim": "SV 1.6L",
        "price": 6400,
        "vin": "3N1CN8EVXML861036",
        "mileage": 130000,
        "mmr": 3825,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2020,
        "make": "DODGE",
        "model": "GRAND CARAVAN",
        "trim": "SXT 3.6L V6",
        "price": 5900,
        "vin": "2C4RDGCG9LR200818",
        "mileage": 160000,
        "mmr": 4025,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2014,
        "make": "CHEVROLET",
        "model": "VOLT",
        "trim": "PREMIUM HYBRID/PLUG-IN",
        "price": 5300,
        "vin": "1G1RB6E43EU118259",
        "mileage": 140000,
        "mmr": 2150,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2014,
        "make": "FORD",
        "model": "ESCAPE",
        "trim": "TITANIUM 2.0L",
        "price": 4500,
        "vin": "1FMCU0J90EUD37116",
        "mileage": 140000,
        "mmr": 2500,
        "color": "orange",
        "location": "Houston"
    },
    {
        "year": 2020,
        "make": "NISSAN",
        "model": "VERSA",
        "trim": "SV 1.6L",
        "price": 6400,
        "vin": "3N1CN8EV8LL811055",
        "mileage": 120000,
        "mmr": 4500,
        "color": "white",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "NISSAN",
        "model": "ARMADA",
        "trim": "SL 5.6L V8",
        "price": 7900,
        "vin": "JN8AY2ND1H9004879",
        "mileage": 170000,
        "mmr": 5225,
        "color": "blue",
        "location": "Houston"
    },
    {
        "year": 2016,
        "make": "NISSAN",
        "model": "MURANO",
        "trim": "S 3.5L V6",
        "price": 6500,
        "vin": "5N1AZ2MG6GN126059",
        "mileage": 140000,
        "mmr": 3525,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2014,
        "make": "DODGE",
        "model": "DURANGO",
        "trim": "LIMITED 3.6L V6",
        "price": 6200,
        "vin": "1C4RDHDG2EC266725",
        "mileage": 170000,
        "mmr": 2675,
        "color": "white",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "FORD",
        "model": "EXPLORER",
        "trim": "3.5L V6",
        "price": 5900,
        "vin": "1FM5K7B85HGE10562",
        "mileage": 180000,
        "mmr": 3500,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2016,
        "make": "KIA",
        "model": "SORENTO",
        "trim": "LX 3.3L V6",
        "price": 5200,
        "vin": "5XYPGDA58GG046479",
        "mileage": 170000,
        "mmr": 1875,
        "color": "blue",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "FORD",
        "model": "ESCAPE",
        "trim": "SE 4X4",
        "price": 5900,
        "vin": "1FMCU9GD6HUB00604",
        "mileage": 100000,
        "mmr": 4525,
        "color": "white",
        "location": "Houston"
    },
    {
        "year": 2015,
        "make": "INFINITI",
        "model": "QX60",
        "trim": "3.5L V6",
        "price": 6200,
        "vin": "5N1AL0MM8FC511080",
        "mileage": 170000,
        "mmr": 2225,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2019,
        "make": "FORD",
        "model": "FIESTA",
        "trim": "SE 1.6L",
        "price": 4900,
        "vin": "3FADP4BJ4KM135286",
        "mileage": 120000,
        "mmr": 2500,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2014,
        "make": "FORD",
        "model": "EXPEDITION",
        "trim": "LIMITED V8 5.4L",
        "price": 6800,
        "vin": "1FMJU1K52EEF31326",
        "mileage": 180000,
        "mmr": 3675,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2019,
        "make": "NISSAN",
        "model": "SENTRA",
        "trim": "S 1.8L",
        "price": 5800,
        "vin": "3N1AB7AP4KY212981",
        "mileage": 130000,
        "mmr": 2550,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "KIA",
        "model": "SEDONA",
        "trim": "LX 3.3L V6",
        "price": 5900,
        "vin": "KNDMB5C16H6251661",
        "mileage": 140000,
        "mmr": 3150,
        "color": "grey",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "HYUNDAI",
        "model": "SONATA",
        "trim": "SEDAN 2.4L",
        "price": 4900,
        "vin": "5NPE24AF7HH540499",
        "mileage": 160000,
        "mmr": 2350,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2014,
        "make": "JEEP",
        "model": "GRAND CHEROKEE",
        "trim": "OVERLAND 3.6L V6",
        "price": 6900,
        "vin": "1C4RJECG3EC473195",
        "mileage": 160000,
        "mmr": 3650,
        "color": "grey",
        "location": "Houston"
    },
    {
        "year": 2015,
        "make": "ACURA",
        "model": "RDX",
        "trim": "TECHNOLOGY 3.5L V6",
        "price": 6400,
        "vin": "5J8TB3H56FL001414",
        "mileage": 170000,
        "mmr": 4800,
        "color": "grey",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "FORD",
        "model": "ESCAPE",
        "trim": "SE 2.0L",
        "price": 6300,
        "vin": "1FMCU9G90HUE37961",
        "mileage": 120000,
        "mmr": 4150,
        "color": "white",
        "location": "Houston"
    },
    {
        "year": 2016,
        "make": "DODGE",
        "model": "GRAND CARAVAN",
        "trim": "SXT 3.6L V6",
        "price": 3900,
        "vin": "2C4RDGCG7GR178713",
        "mileage": 190000,
        "mmr": 1100,
        "color": "beige",
        "location": "Houston"
    },
    {
        "year": 2016,
        "make": "FIAT",
        "model": "500X",
        "trim": "EASY 2.4L AWD",
        "price": 5500,
        "vin": "ZFBCFYBT0GP392810",
        "mileage": 110000,
        "mmr": 2375,
        "color": "red",
        "location": "Houston"
    },
    {
        "year": 2016,
        "make": "JEEP",
        "model": "CHEROKEE",
        "trim": "LATITUDE 2.4L",
        "price": 5900,
        "vin": "1C4PJLCB0GW114002",
        "mileage": 160000,
        "mmr": 2975,
        "color": "grey",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "FORD",
        "model": "EXPLORER",
        "trim": "XLT 3.5L V6",
        "price": 7300,
        "vin": "1FM5K7D84HGA69037",
        "mileage": 150000,
        "mmr": 5400,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "HYUNDAI",
        "model": "ACCENT",
        "trim": "SE 1.6L",
        "price": 4900,
        "vin": "KMHCT4AE0HU396291",
        "mileage": 120000,
        "mmr": 2450,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2014,
        "make": "BUICK",
        "model": "ENCLAVE",
        "trim": "LEATHER 3.6L V6",
        "price": 5900,
        "vin": "5GAKRBKD3EJ304792",
        "mileage": 160000,
        "mmr": 2325,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "CHEVROLET",
        "model": "TRAVERSE",
        "trim": "LT 3.6L V6",
        "price": 5700,
        "vin": "1GNKRGKD6HJ313543",
        "mileage": 180000,
        "mmr": 2025,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2019,
        "make": "FORD",
        "model": "ESCAPE",
        "trim": "S 2.5L",
        "price": 5900,
        "vin": "1FMCU0F75KUB94862",
        "mileage": 160000,
        "mmr": 1750,
        "color": "white",
        "location": "Houston"
    },
    {
        "year": 2015,
        "make": "NISSAN",
        "model": "ROGUE",
        "trim": "SV 2.5L",
        "price": 5900,
        "vin": "KNMAT2MT4FP530130",
        "mileage": 140000,
        "mmr": 2775,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2015,
        "make": "NISSAN",
        "model": "PATHFINDER",
        "trim": "SV 3.5L V6",
        "price": 6400,
        "vin": "5N1AR2MNXFC704253",
        "mileage": 150000,
        "mmr": 1850,
        "color": "white",
        "location": "Houston"
    },
    {
        "year": 2014,
        "make": "GMC",
        "model": "YUKON XL",
        "trim": "SLT 5.3L V8",
        "price": 6500,
        "vin": "1GKS1KE09ER196182",
        "mileage": 170000,
        "mmr": 3075,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2015,
        "make": "DODGE",
        "model": "DURANGO",
        "trim": "SXT 3.6L V6",
        "price": 6300,
        "vin": "1C4RDHAG7FC891899",
        "mileage": 180000,
        "mmr": 2850,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "JEEP",
        "model": "CHEROKEE",
        "trim": "LATITUDE 3.2L V6",
        "price": 5900,
        "vin": "1C4PJLCS5HW547459",
        "mileage": 160000,
        "mmr": 3075,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2020,
        "make": "KIA",
        "model": "OPTIMA",
        "trim": "LX SEDAN 2.4L",
        "price": 7600,
        "vin": "5XXGT4L33LG437383",
        "mileage": 120000,
        "mmr": 4975,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2018,
        "make": "HYUNDAI",
        "model": "IONIQ",
        "trim": "HYBRID LIMITED 1.6L",
        "price": 7800,
        "vin": "KMHC85LC7JU075261",
        "mileage": 110000,
        "mmr": 3175,
        "color": "white",
        "location": "Houston"
    },
    {
        "year": 2019,
        "make": "NISSAN",
        "model": "SENTRA",
        "trim": "SV",
        "price": 6400,
        "vin": "3N1AB7AP9KY441656",
        "mileage": 100000,
        "mmr": 4250,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "DODGE",
        "model": "GRAND CARAVAN",
        "trim": "SXT 3.6L V6",
        "price": 4200,
        "vin": "2C4RDGCG0HR617025",
        "mileage": 170000,
        "mmr": 2300,
        "color": "red",
        "location": "Houston"
    },
    {
        "year": 2019,
        "make": "DODGE",
        "model": "JOURNEY",
        "trim": "SE 3.6L V6",
        "price": 5900,
        "vin": "3C4PDCBG6KT836724",
        "mileage": 130000,
        "mmr": 3950,
        "color": "red",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "NISSAN",
        "model": "SENTRA",
        "trim": "S 1.8L",
        "price": 5200,
        "vin": "3N1AB7AP7HY407921",
        "mileage": 120000,
        "mmr": 2450,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2014,
        "make": "DODGE",
        "model": "GRAND CARAVAN",
        "trim": "SE 3.6L V6",
        "price": 3900,
        "vin": "2C4RDGBG7ER151753",
        "mileage": 180000,
        "mmr": 750,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2016,
        "make": "NISSAN",
        "model": "ALTIMA",
        "trim": "2.5 S",
        "price": 5700,
        "vin": "1N4AL3AP5GC275550",
        "mileage": 130000,
        "mmr": 2775,
        "color": "grey",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "CHEVROLET",
        "model": "TRAVERSE",
        "trim": "LT",
        "price": 5900,
        "vin": "1GNKRGKD8HJ247416",
        "mileage": 150000,
        "mmr": 2800,
        "color": "grey",
        "location": "Houston"
    },
    {
        "year": 2016,
        "make": "FORD",
        "model": "EXPLORER",
        "trim": "3.5L V6",
        "price": 6900,
        "vin": "1FM5K7B8XGGC33361",
        "mileage": 150000,
        "mmr": 4575,
        "color": "red",
        "location": "Houston"
    },
    {
        "year": 2018,
        "make": "NISSAN",
        "model": "ALTIMA",
        "trim": "2.5 SL",
        "price": 6900,
        "vin": "1N4AL3APXJC125330",
        "mileage": 140000,
        "mmr": 3575,
        "color": "grey",
        "location": "Houston"
    },
    {
        "year": 2018,
        "make": "KIA",
        "model": "NIRO",
        "trim": "EX 1.6L HYBRID",
        "price": 5900,
        "vin": "KNDCC3LC9J5131492",
        "mileage": 179000,
        "mmr": 2250,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2016,
        "make": "KIA",
        "model": "SORENTO",
        "trim": "LX 2.4L",
        "price": 5900,
        "vin": "5XYPG4A39GG161722",
        "mileage": 160000,
        "mmr": 3050,
        "color": "red",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "JAGUAR",
        "model": "F-PACE",
        "trim": "35T R-SPORT 3.0L V6 AWD",
        "price": 10300,
        "vin": "SADCL2BV1HA489253",
        "mileage": 120000,
        "mmr": 5225,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2016,
        "make": "DODGE",
        "model": "CHARGER",
        "trim": "SE",
        "price": 7800,
        "vin": "2C3CDXBG6GH163654",
        "mileage": 140000,
        "mmr": 4850,
        "color": "grey",
        "location": "Houston"
    },
    {
        "year": 2016,
        "make": "NISSAN",
        "model": "ROGUE",
        "trim": "S 2.5L",
        "price": 5900,
        "vin": "KNMAT2MVXGP732893",
        "mileage": 130000,
        "mmr": 3375,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2015,
        "make": "KIA",
        "model": "SOUL",
        "trim": "1.6L",
        "price": 3900,
        "vin": "KNDJN2A24F7761728",
        "mileage": 150000,
        "mmr": 1950,
        "color": "green",
        "location": "Houston"
    },
    {
        "year": 2014,
        "make": "TOYOTA",
        "model": "PRIUS V",
        "trim": "TWO HYBRID 1.8L",
        "price": 6400,
        "vin": "JTDZN3EU8E3304740",
        "mileage": 149000,
        "mmr": 6250,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2014,
        "make": "GMC",
        "model": "ACADIA",
        "trim": "DENALI 3.6L V6",
        "price": 5400,
        "vin": "1GKKRTKD5EJ354182",
        "mileage": 170000,
        "mmr": 3200,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2015,
        "make": "FORD",
        "model": "F-150",
        "trim": "XLT V6 CREW PICKUP RWD",
        "price": 10900,
        "vin": "1FTEW1CP5FKD94806",
        "mileage": 189000,
        "mmr": 6125,
        "color": "red",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "FORD",
        "model": "FOCUS",
        "trim": "S 2.0L",
        "price": 3600,
        "vin": "1FADP3E21HL313938",
        "mileage": 130000,
        "mmr": 2400,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2020,
        "make": "KIA",
        "model": "OPTIMA",
        "trim": "LX SEDAN 2.4L",
        "price": 6800,
        "vin": "5XXGT4L30LG411551",
        "mileage": 160000,
        "mmr": 3150,
        "color": "white",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "DODGE",
        "model": "JOURNEY",
        "trim": "CROSSROAD PLUS 3.6L V6",
        "price": 4800,
        "vin": "3C4PDCGG0HT510032",
        "mileage": 150000,
        "mmr": 1900,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2013,
        "make": "HONDA",
        "model": "ODYSSEY",
        "trim": "EX 3.5L V6",
        "price": 5500,
        "vin": "5FNRL5H45DB083788",
        "mileage": 189000,
        "mmr": 3150,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2017,
        "make": "JEEP",
        "model": "CHEROKEE",
        "trim": "LATITUDE 3.2L V6",
        "price": 4900,
        "vin": "1C4PJMCS4HW609164",
        "mileage": 180000,
        "mmr": 1925,
        "color": "red",
        "location": "Houston"
    },
    {
        "year": 2014,
        "make": "KIA",
        "model": "FORTE",
        "trim": "LX Sedan 1.8L",
        "price": 3800,
        "vin": "KNAFX4A63E5087805",
        "mileage": 169000,
        "mmr": 1425,
        "color": "white",
        "location": "Houston"
    },
    {
        "year": 2016,
        "make": "FORD",
        "model": "ESCAPE",
        "trim": "SE 2.0L 4X4",
        "price": 5900,
        "vin": "1FMCU9G93GUB63427",
        "mileage": 140000,
        "mmr": 2725,
        "color": "white",
        "location": "Houston"
    },
    {
        "year": 2012,
        "make": "VOLVO",
        "model": "S60",
        "trim": "T5 2.4L SEDAN",
        "price": 4800,
        "vin": "YV1622FS2C2112102",
        "mileage": 125000,
        "mmr": 2475,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2016,
        "make": "DODGE",
        "model": "GRAND CARAVAN",
        "trim": "SXT PLUS",
        "price": 5300,
        "vin": "2C4RDGCG9GR386849",
        "mileage": 150000,
        "mmr": 2675,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2016,
        "make": "FORD",
        "model": "FOCUS",
        "trim": "SE 2.0L Sedan",
        "price": 3900,
        "vin": "1FADP3F20GL339718",
        "mileage": 140000,
        "mmr": 2075,
        "color": "black",
        "location": "Houston"
    },
    {
        "year": 2014,
        "make": "CHEVROLET",
        "model": "TRAVERSE",
        "trim": "LT 3.6L V6",
        "price": 4800,
        "vin": "1GNKRHKD8EJ121364",
        "mileage": 170000,
        "mmr": 1825,
        "color": "silver",
        "location": "Houston"
    },
    {
        "year": 2013,
        "make": "FORD",
        "model": "EDGE",
        "trim": "LIMITED 3.5L V6",
        "price": 4200,
        "vin": "2FMDK3KC1DBE25151",
        "mileage": 180000,
        "mmr": 1825,
        "color": "white",
        "location": "Houston"
    }
] as {
    year: number;
    make: string;
    model: string;
    trim: string;
    price: number;
    vin: string;
    mileage: number;
    mmr: number;
    color: string;
    location: string;
}[];

export async function seedMarketComps() {
    let created = 0;
    let updated = 0;

    for (const c of COMPS) {
        const result = await prisma.marketComp.upsert({
            where: { vin: c.vin },
            create: c,
            update: c,
        });
        // upsert не говорит напрямую create/update, поэтому считаем через отдельный findUnique было бы дороже -
        // здесь просто логируем факт загрузки
        void result;
        created++;
    }

    console.log(`MarketComp: загружено/обновлено ${created} записей`);
}

if (require.main === module) {
    seedMarketComps()
        .catch((e) => {
            console.error(e);
            process.exit(1);
        })
        .finally(async () => {
            await prisma.$disconnect();
        });
}