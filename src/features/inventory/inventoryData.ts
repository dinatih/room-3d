// =============================================

import { SHOE_HAT_RACK } from '@features/scene/shoeHatRackData';
import householdShowcaseItems from './householdShowcaseItems.json';
// INVENTORY DATA — port de js/ui/inventoryData.js
// dims: { w, d, h } en cm (w=X, d=Z, h=Y)
// =============================================

export type ConsumableFrequency = 'hebdo' | 'mensuel' | 'trimestriel' | 'annuel';

export interface InventoryItem {
  id: string;
  name: string;
  brand: string;
  category: string;
  qty: number;
  dims: { w: number; d: number; h: number };
  notes?: string;
  glbPath?: string;
  photos?: string[];
  /** Illustrated anatomical / rig reference; independent of the 3D asset. */
  referenceSheet?: string;
  url?: string;
  links?: { label: string; href: string }[];
  price?: string;
  description?: string;
  // Consumable-specific
  frequency?: ConsumableFrequency;
  stock?: number;
  location?: string;
  tags?: string[];
}

export interface StorageSpace {
  id: string;
  name: string;
  dims: { w: number; d: number; h: number };
  notes?: string;
}

export interface Category {
  id: string;
  label: string;
  icon?: string;
}

export const INVENTORY: InventoryItem[] = [
  {"id": "magic-sponge", "name": "Éponge magique blanche — 10 × 6 × 2 cm", "brand": "Temu", "category": "consumable", "qty": 3, "dims": {"w": 10.0, "d": 6.0, "h": 2.0}, "glbPath": "items/magic-sponge/MagicSponge.glb", "photos": ["items/magic-sponge/product-1.jpg", "items/magic-sponge/MagicSponge-three-quarter.png", "items/magic-sponge/MagicSponge-front.png", "items/magic-sponge/MagicSponge-back.png"], "url": "https://www.temu.com/fr/g-601099697161462.html", "stock": 3, "location": "STACKSTOD du DRÖNA SDB Ouest ; meuble bas SDB Ouest ; PLOGSVÄNG sous évier cuisine", "notes": "Trois éponges unitaires, sans emballage. Dimensions 10 × 6 × 2 cm indiquées sur la fiche Temu. Mousse blanche à pores fins. La fiche commerciale propose des lots ; quantité de la scène : 3."},
  {"id": "rowenta-dr8250", "name": "Rowenta Access Steam Force DR8250 — défroisseur à tête chauffante", "brand": "Rowenta", "category": "bathroom", "qty": 1, "dims": {"w": 11.1, "d": 24.15, "h": 28.3}, "glbPath": "items/rowenta-dr8250/RowentaDR8250.glb", "photos": ["items/rowenta-dr8250/product-1.jpg", "items/rowenta-dr8250/product-2.jpg", "items/rowenta-dr8250/RowentaDR8250-three-quarter.png", "items/rowenta-dr8250/RowentaDR8250-front.png", "items/rowenta-dr8250/RowentaDR8250-back.png"], "url": "https://www.amazon.fr/dp/B09C6LDJHS", "location": "Étagère du placard SDB", "notes": "Appareil correspondant au lien fourni sous le nom Calor. Corps anthracite, semelle métallique à sorties vapeur, gâchette, deux réglages, réservoir et cordon enroulé. Dimensions estimées, cordon inclus dans la profondeur de l’aperçu."},

  {"id": "axe-cherry-fizz-rollon", "name": "AXE Déodorant Homme Bille Cherry Fizz Collection Prestige 50ml", "brand": "AXE", "category": "bathroom", "qty": 1, "dims": {"w": 4.5, "d": 4.5, "h": 10.7}, "price": "4,72", "url": "https://www.amazon.fr/dp/B0DZP5C14H?th=1", "location": "Tablette du placard SDB", "description": "Découvre le déodorant homme bille AXE Cherry Fizz issu de notre gamme Collection Parfum Prestige, au format 50 ml.     Reste confiant toute la journée grâce à la protection anti-odeurs de 48 h du déodorant bille AXE Cherry Fizz.     Collection Parfum Prestige : déodorant au parfum frais de pomme, d'eucalyptus, d'ambre et de cerise, élaboré par des maîtres parfumeurs reconnus dans le monde entier.     Un format bille ultra-pratique pour un déodorant qui sèche 2 x plus vite*.     L'emballage de ce déodorant pour homme AXE est entièrement recyclable. Dépose-moi dans le bac de tri !     Tu aimes le parfum de ce déodorant ? AXE Cherry Fizz existe aussi en gel douche pour encore plus de fraîcheur.", "notes": "Prix relevé dans Chrome : 4,72 € à l’unité. Modèle Blender unitaire sans carton ni emballage de lot, impression issue des photos Amazon. Dimensions du modèle estimées hors emballage. Flacon bille fermé de 50 ml, posé sur la tablette du placard SDB.", "glbPath": "items/axe-cherry-fizz-rollon/axe-cherry-fizz-rollon.glb", "photos": ["items/axe-cherry-fizz-rollon/product-1.jpg", "items/axe-cherry-fizz-rollon/product-2.jpg", "items/axe-cherry-fizz-rollon/product-3.jpg", "items/axe-cherry-fizz-rollon/product-4.jpg", "items/axe-cherry-fizz-rollon/product-5.jpg", "items/axe-cherry-fizz-rollon/product-6.jpg", "items/axe-cherry-fizz-rollon/product-7.jpg", "items/axe-cherry-fizz-rollon/product-8.jpg", "items/axe-cherry-fizz-rollon/preview-three-quarter.png", "items/axe-cherry-fizz-rollon/preview-front.png", "items/axe-cherry-fizz-rollon/preview-back.png"]},
  {"id": "axe-ultime-cherry-fizz", "name": "AXE Gel Douche Homme Ultime Cherry Fizz 2x225ml", "brand": "AXE", "category": "bathroom", "qty": 2, "dims": {"w": 7.3, "d": 4.03, "h": 15.9}, "price": "2,53", "url": "https://www.amazon.fr/dp/B0GQVLTKB3?th=1", "location": "Tablette du placard SDB", "description": "Découvre le gel douche homme AXE Cherry Fizz au format 2 x 225 ml, issu de notre nouvelle gamme Axe Ultime, aux parfums d'exception et à la mousse ultra-onctueuse.     Le parfum rafraîchissant de bergamote, de sauge et de genévrier de ce gel douche, est élaboré par des maîtres parfumeurs renommés.     Profite de la formule la plus moussante jamais développée par AXE, pour une peau irrésistiblement douce et propre.     Verse le gel douche dans le creux de ta main. Laisse-toi emporter par notre expérience de douche ultime et fais mousser sur ton corps.     Tu aimes le parfum de ce gel douche ? AXE Cherry Fizz existe aussi en déodorant pour encore plus de fraîcheur. En plus, la bouteille de ce gel douche est majoritairement recyclable. Dépose-la dans le bac de tri !", "notes": "Prix relevé dans Chrome : 5,06 € le lot de deux, soit 2,53 € par produit. Modèle Blender unitaire sans carton ni emballage de lot, impression issue des photos Amazon. Dimensions du modèle estimées hors emballage. Deux flacons de 225 ml sur la tablette du placard SDB.", "glbPath": "items/axe-ultime-cherry-fizz/axe-ultime-cherry-fizz.glb", "photos": ["items/axe-ultime-cherry-fizz/product-1.jpg", "items/axe-ultime-cherry-fizz/product-2.jpg", "items/axe-ultime-cherry-fizz/product-3.jpg", "items/axe-ultime-cherry-fizz/product-4.jpg", "items/axe-ultime-cherry-fizz/product-5.jpg", "items/axe-ultime-cherry-fizz/product-6.jpg", "items/axe-ultime-cherry-fizz/product-7.jpg", "items/axe-ultime-cherry-fizz/product-8.jpg", "items/axe-ultime-cherry-fizz/preview-three-quarter.png", "items/axe-ultime-cherry-fizz/preview-front.png", "items/axe-ultime-cherry-fizz/preview-back.png"]},
  {"id": "elmex-blancheur-douce", "name": "Elmex, Dentifrice Dents Sensibles, Anti-Caries Blancheur Douce, 2 x 75 ml", "brand": "Elmex", "category": "consumable", "qty": 2, "dims": {"w": 4.3, "d": 2.61, "h": 17.7}, "price": "4,28", "url": "https://www.amazon.fr/dp/B0BFBRPWXV?th=1", "location": "TISKEN lavabo et douche", "description": "DENTIFRICE BLANCHEUR : Elmex dentifrice Anti-Caries Blancheur Douce possède une formule sans colorants, spécialement conçue pour garder les dents blanches, protéger les dents contre les caries et soulager la sensibilité dentaire     MULTIACTION : Ce dentifrice blancheur Elmex lutte contre les caries et le tartre dentaire, reminéralise l'émail, aide à protéger les dents contre la sensibilité dentaire et contribue à rétablir la blancheur naturelle des dents.     UNE FORMULE EFFICACE : Ce dentifrice Elmex possède une formule à base de la technologie elmex Neo-Aminex Amine + Fluorure qui renforce l'émail dentaire et aide à reminéraliser les dents pour une prévention efficace des caries. Le tout sans colorants.     MODE D'EMPLOI : Procédez à un brossage régulier, deux fois par jour, de préférence après les repas, pendant deux minutes. Pour plus d'efficacité, ce dentifrice peut être associé à la solution dentaire Elmex Sensitive Original.     DES DENTS SAINES AVEC ELMEX : Marque N°1 recommandée par les dentistes, Elmex propose à ses consommateurs des produits d'hygiène bucco-dentaire performants aux bienfaits scientifiquement prouvés.", "notes": "Prix relevé dans Chrome : 8,56 € le lot de deux, soit 4,28 € par produit. Modèle Blender unitaire sans carton ni emballage de lot, impression issue des photos Amazon. Dimensions du modèle estimées hors emballage. Un tube de 75 ml dans chacun des deux TISKEN.", "glbPath": "items/elmex-blancheur-douce/elmex-blancheur-douce.glb", "photos": ["items/elmex-blancheur-douce/product-1.jpg", "items/elmex-blancheur-douce/product-2.jpg", "items/elmex-blancheur-douce/product-3.jpg", "items/elmex-blancheur-douce/product-4.jpg", "items/elmex-blancheur-douce/product-5.jpg", "items/elmex-blancheur-douce/product-6.jpg", "items/elmex-blancheur-douce/product-7.jpg", "items/elmex-blancheur-douce/product-8.jpg", "items/elmex-blancheur-douce/preview-three-quarter.png", "items/elmex-blancheur-douce/preview-front.png", "items/elmex-blancheur-douce/preview-back.png"], "stock": 2, "frequency": "mensuel"},
  {"id":"mennen-intracable","name":"Mennen Intraçable 72h — stick large 60 ml","brand":"Mennen","category":"bathroom","qty":1,"dims":{"w":6,"d":3.5,"h":11.5},"price":"6,85","location":"STACKSTOD du DRÖNA SDB Est","url":"https://lasante.net/espace-para/parapharmacie-hygiene/deodorants/mennen-deodorant-intracable-72h-stick-large-60-ml.html?gclid=Cj0KCQiAk_DXBhCoARIsAHE-omMmG1Ioc2Q0YCf3gXB_M-ztNq08NZXwVMUXLPy2mRZ3E4nH2X-cajAaAsynEALw_wcB","notes":"Stick large bleu, protection 72 h. Reconstitution Blender depuis les photos produit ; dimensions estimées.","glbPath":"items/mennen-intracable/mennen-intracable.glb","photos":["items/mennen-intracable/product-1.jpg","items/mennen-intracable/product-2.jpg","items/mennen-intracable/product-3.jpg","items/mennen-intracable/product-4.jpg","items/mennen-intracable/preview-three-quarter.png","items/mennen-intracable/preview-front.png","items/mennen-intracable/preview-back.png"],"description":"Stick large bleu, protection 72 h."},
  {"id":"dior-fahrenheit","name":"Dior Fahrenheit — eau de toilette 100 ml","brand":"Dior","category":"bathroom","qty":1,"dims":{"w":6,"d":3.5,"h":15},"price":"128,00","location":"Meuble en T, à côté de la tête de mannequin","url":"https://www.nocibe.fr/fr/p/1069008304?variant=547414&trac=DO_FR.01.01_Shopping.P_Shopping.Google.23614133690.196670355271.547414.online.PM&gad_source=1&gad_campaignid=23614133690&gbraid=0AAAAADvEy7VbNSLIou-njGraW6aZlUT1H&gclid=Cj0KCQiAk_DXBhCoARIsAHE-omPz2wDx9Nx13lvvVeZKP6aE91fHrCYvwM-BrSjuXkVDq27Rf1IjeMwaAglMEALw_wcB","notes":"Mandarine, violette, bois et cuir. Prix utilisateur conservé ; offre Nocibé observée à 89,60 € avec code, prix de référence 128 €. Reconstitution Blender depuis les photos produit ; dimensions estimées.","glbPath":"items/dior-fahrenheit/dior-fahrenheit.glb","photos":["items/dior-fahrenheit/product-1.jpg","items/dior-fahrenheit/preview-three-quarter.png","items/dior-fahrenheit/preview-front.png","items/dior-fahrenheit/preview-back.png"],"description":"Mandarine, violette, bois et cuir. Prix utilisateur conservé ; offre Nocibé observée à 89,60 € avec code, prix de référence 128 €."},
  {"id":"guerlain-habit-rouge","name":"Guerlain Habit Rouge — eau de toilette 50 ml","brand":"Guerlain","category":"bathroom","qty":1,"dims":{"w":5.2,"d":3,"h":10.5},"price":"88,00","location":"Meuble en T, à côté du Dior","url":"https://www.guerlain.com/fr/fr-fr/p/habit-rouge-de-guerlain-paris-eau-de-toilette-P030482.html?v=G030481","notes":"Accord ambré hespéridé, notes vanillées et cuirées. Référence 50 ml G030481 (le lien initial G030482 désigne le 100 ml). Reconstitution Blender depuis les photos produit ; dimensions estimées.","glbPath":"items/guerlain-habit-rouge/guerlain-habit-rouge.glb","photos":["items/guerlain-habit-rouge/product-1.jpg","items/guerlain-habit-rouge/product-2.jpg","items/guerlain-habit-rouge/preview-three-quarter.png","items/guerlain-habit-rouge/preview-front.png","items/guerlain-habit-rouge/preview-back.png"],"description":"Accord ambré hespéridé, notes vanillées et cuirées. Référence 50 ml G030481 (le lien initial G030482 désigne le 100 ml)."},
  {"id":"axe-dark-temptation","name":"AXE Dark Temptation — spray 200 ml","brand":"AXE","category":"bathroom","qty":1,"dims":{"w":5,"d":5,"h":20.5},"price":"21,00","location":"STACKSTOD du DRÖNA SDB Est","url":"https://www.amazon.fr/dp/B0F1TLCST2?th=1","notes":"Chocolat et tonka, protection anti-odeurs 48 h. Prix utilisateur 21 € pour le lot de 6 × 200 ml ; prix observé 20,15 € le lot, 3,36 € par spray. Reconstitution Blender depuis les photos produit ; dimensions estimées.","glbPath":"items/axe-dark-temptation/axe-dark-temptation.glb","photos":["items/axe-dark-temptation/product-1.jpg","items/axe-dark-temptation/product-2.jpg","items/axe-dark-temptation/product-3.jpg","items/axe-dark-temptation/product-4.jpg","items/axe-dark-temptation/product-5.jpg","items/axe-dark-temptation/product-6.jpg","items/axe-dark-temptation/preview-three-quarter.png","items/axe-dark-temptation/preview-front.png","items/axe-dark-temptation/preview-back.png"],"description":"Chocolat et tonka, protection anti-odeurs 48 h. Prix utilisateur 21 € pour le lot de 6 × 200 ml ; prix observé 20,15 € le lot, 3,36 € par spray."},
  {"id":"axe-cherry-fizz","name":"AXE Cherry Fizz — spray 150 ml","brand":"AXE","category":"bathroom","qty":1,"dims":{"w":4.5,"d":4.5,"h":18},"price":"17,99","location":"STACKSTOD du DRÖNA SDB Est","url":"https://www.amazon.fr/AXE-D%C3%A9odorant-Collection-Anti-transpirant-eucalyptus/dp/B0DY1Z7VYS","notes":"Pomme, eucalyptus, ambre et cerise ; protection anti-odeurs 72 h. Prix du lot de 6 × 150 ml, soit environ 3 € par spray. Reconstitution Blender depuis les photos produit ; dimensions estimées.","glbPath":"items/axe-cherry-fizz/axe-cherry-fizz.glb","photos":["items/axe-cherry-fizz/product-1.jpg","items/axe-cherry-fizz/product-2.jpg","items/axe-cherry-fizz/product-3.jpg","items/axe-cherry-fizz/product-4.jpg","items/axe-cherry-fizz/product-5.jpg","items/axe-cherry-fizz/preview-three-quarter.png","items/axe-cherry-fizz/preview-front.png","items/axe-cherry-fizz/preview-back.png"],"description":"Pomme, eucalyptus, ambre et cerise ; protection anti-odeurs 72 h. Prix du lot de 6 × 150 ml, soit environ 3 € par spray."},
  {"id":"axe-provocation","name":"AXE Provocation — gel douche 5-en-1 400 ml","brand":"AXE","category":"bathroom","qty":1,"dims":{"w":8,"d":4.4,"h":19.8},"price":"3,38","location":"Étagère du placard SDB","url":"https://www.amazon.fr/dp/B0F1TVYMQ1?th=1","notes":"Noix de coco et poivre noir. Flacon noir à ailes violettes. Reconstitution Blender depuis les photos produit ; dimensions estimées.","glbPath":"items/axe-provocation/axe-provocation.glb","photos":["items/axe-provocation/product-1.jpg","items/axe-provocation/product-2.jpg","items/axe-provocation/product-3.jpg","items/axe-provocation/product-4.jpg","items/axe-provocation/product-5.jpg","items/axe-provocation/product-6.jpg","items/axe-provocation/product-7.jpg","items/axe-provocation/preview-three-quarter.png","items/axe-provocation/preview-front.png","items/axe-provocation/preview-back.png"],"description":"Noix de coco et poivre noir. Flacon noir à ailes violettes."},
  {"id":"mixa-bebe","name":"Mixa Bébé — lait de toilette très doux 750 ml","brand":"Mixa","category":"bathroom","qty":1,"dims":{"w":9,"d":5,"h":25},"price":"6,50","location":"Bord du meuble SDB Est, devant le DRÖNA","url":"https://www.amazon.fr/Mixa-B%C3%A9b%C3%A9-Quotidienne-D%C3%A9licates-Hypoallerg%C3%A9nique/dp/B0FCSL71BG","notes":"Lait de toilette sans rinçage, huile d’amande douce et vitamine E ; flacon blanc à pompe bleue. Reconstitution Blender depuis les photos produit ; dimensions estimées.","glbPath":"items/mixa-bebe/mixa-bebe.glb","photos":["items/mixa-bebe/product-1.jpg","items/mixa-bebe/product-2.jpg","items/mixa-bebe/product-3.jpg","items/mixa-bebe/product-4.jpg","items/mixa-bebe/product-5.jpg","items/mixa-bebe/product-6.jpg","items/mixa-bebe/preview-three-quarter.png","items/mixa-bebe/preview-front.png","items/mixa-bebe/preview-back.png"],"description":"Lait de toilette sans rinçage, huile d’amande douce et vitamine E ; flacon blanc à pompe bleue."},
  {
    id: 'grass-rug-sdb', name: 'Tapis gazon synthétique', brand: 'Lidl',
    category: 'bathroom', qty: 1, price: '15,00', dims: { w: 200, d: 100, h: 1.2 },
    glbPath: 'items/grass-rug/grass-rug.glb',
    location: 'Salle de bain (au sol devant la douche)',
    tags: ['salle de bain', 'tapis', 'gazon'],
    notes: 'Tapis gazon synthétique 200 × 100 × 1,2 cm acheté chez Lidl (15 €). Modèle Blender GLB avec texture seamless et sous-face caoutchouc.'
  },
  {
    id: 'kabba-laundry-bag', name: 'Cabas KABBA rouge MAXI FAMILLE — linge sale', brand: 'Maxi Bazar',
    category: 'bathroom', qty: 1, price: '5,99', dims: { w: 69.46, d: 28.01, h: 77.03 },
    glbPath: 'items/kabba-laundry-bag/KabbaLaundryBag.glb',
    photos: ['items/kabba-laundry-bag/product-1.jpg', 'items/kabba-laundry-bag/product-2.jpg', 'items/kabba-laundry-bag/product-3.jpg', 'items/kabba-laundry-bag/KabbaLaundryBag-three-quarter.png', 'items/kabba-laundry-bag/KabbaLaundryBag-front.png', 'items/kabba-laundry-bag/KabbaLaundryBag-back.png'],
    url: 'https://maxibazar.fr/sac-multi-usages-xxl-70x53x30cm',
    location: 'Sous l’étagère triangulaire du placard SDB, sur un crochet côté douche',
    notes: 'Sac personnel à linge sale, rouge imprimé MAXI FAMILLE. Réf. Maxi Bazar 2101000082, prix de la fiche 5,99 €. Dimensions annoncées du corps 70 × 53 × 30 cm ; la photo cotée indique 59 × 50 × 28 cm. Reconstitution souple et légèrement affaissée, hauteur avec anses environ 77 cm. Trois photos commerciales avant les rendus Blender.'
  },

  {
    id: 'temu-sock-dryer-20', name: 'Séchoir à chaussettes — 20 pinces, gris', brand: 'LDQ / Temu',
    category: 'storage', qty: 1, price: '7,80', dims: { w: 37, d: 10, h: 19.5 },
    glbPath: 'items/temu-sock-dryer-20/SockDryer20.glb',
    photos: ['items/temu-sock-dryer-20/product-1.jpg', 'items/temu-sock-dryer-20/product-2.jpg', 'items/temu-sock-dryer-20/product-3.jpg', 'items/temu-sock-dryer-20/product-4.jpg', 'items/temu-sock-dryer-20/product-5.jpg', 'items/temu-sock-dryer-20/product-6.jpg', 'items/temu-sock-dryer-20/SockDryer20-three-quarter.png', 'items/temu-sock-dryer-20/SockDryer20-front.png', 'items/temu-sock-dryer-20/SockDryer20-back.png', 'items/temu-sock-dryer-20/SockDryer20Loaded-three-quarter.png', 'items/temu-sock-dryer-20/SockDryer20Loaded-front.png', 'items/temu-sock-dryer-20/SockDryer20Loaded-back.png'],
    url: 'https://www.temu.com/fr/sechoir-20-pinces-g-607236952849850.html',
    tags: ['buanderie', 'séchage'], location: 'MACKAPÄR — barre basse',
    notes: 'Un séchoir à 7,80 € (prix utilisateur), suspendu sur la barre basse du MACKAPÄR : dix paires de chaussettes rouges sur une rangée et dix caleçons rouges sur l’autre. Modèle gris de la photo principale : cadre arrondi, deux rangées de dix pinces inox avec protections grises et crochet suspendu. Largeur 37 cm et profondeur 10 cm selon la photo cotée ; hauteur et détails des pinces estimés. Six photos commerciales avant les trois rendus Blender.'
  },

  {
    id: 'temu-grill-tongs', name: 'Pince inox pour grillades — poignées rouges', brand: 'Temu',
    category: 'kitchen', qty: 1, price: '3,80', dims: { w: 10.2, d: 25.8, h: 1.45 },
    glbPath: 'items/temu-grill-tongs/GrillTongs.glb',
    photos: ['items/temu-grill-tongs/product-1.jpg', 'items/temu-grill-tongs/product-2.jpg', 'items/temu-grill-tongs/product-3.jpg', 'items/temu-grill-tongs/product-4.jpg', 'items/temu-grill-tongs/product-5.jpg', 'items/temu-grill-tongs/product-6.jpg', 'items/temu-grill-tongs/product-7.jpg', 'items/temu-grill-tongs/product-8.jpg', 'items/temu-grill-tongs/GrillTongs-three-quarter.png', 'items/temu-grill-tongs/GrillTongs-front.png', 'items/temu-grill-tongs/GrillTongs-back.png'],
    url: 'https://www.temu.com/fr/pince-g-601099729677712.html',
    notes: 'Pince de cuisine et barbecue en inox, poignées antidérapantes rouges, ressort en U et mâchoires dentées. Longueur 25,8 cm et ouverture 10,2 cm selon la photo cotée ; épaisseur de la bande estimée. Prix utilisateur 3,80 €. Reconstitution Blender présentée ouverte et posée à plat. Huit images commerciales avant les trois rendus.'
  },

  {
    id: 'heart-earbuds-unlit', location: 'Bureau 2, à côté du téléphone', name: 'Écouteurs cœur sans lumière — rouges', brand: 'Temu',
    category: 'tech', qty: 1, price: '13,00', dims: { w: 6.55, d: 8.15, h: 4.44 },
    glbPath: 'items/heart-earbuds-unlit/HeartEarbudsUnlit.glb',
    photos: ['items/heart-earbuds-unlit/product-1.jpg', 'items/heart-earbuds-unlit/product-2.jpg', 'items/heart-earbuds-unlit/product-3.jpg', 'items/heart-earbuds-unlit/product-4.jpg', 'items/heart-earbuds-unlit/product-5.jpg', 'items/heart-earbuds-unlit/product-6.jpg', 'items/heart-earbuds-unlit/HeartEarbudsUnlit-three-quarter.png', 'items/heart-earbuds-unlit/HeartEarbudsUnlit-front.png', 'items/heart-earbuds-unlit/HeartEarbudsUnlit-back.png'],
    url: 'https://www.temu.com/fr/ecouteurs-g-606750782628703.html',
    notes: 'Modèle rouge sans contour lumineux : boîtier rouge ouvert, intérieur blanc, logements en cœur, contacts dorés et deux écouteurs séparés. Prix utilisateur 13 €. La photo produit indique 6 cm de large et 4,3 cm de haut pour le boîtier ouvert ; profondeur et détails estimés. Les dimensions de la fiche décrivent l’ensemble 3D présenté avec les écouteurs devant le boîtier. Reconstitution Blender sans matériau émissif.'
  },

  {
    id: 'temu-seven-hook', name: 'Crochet rotatif adhésif à 7 griffes — blanc', brand: 'AQUASAFE / Temu',
    category: 'kitchen', qty: 1, price: '4,60', dims: { w: 9, d: 9, h: 10 },
    glbPath: 'items/temu-seven-hook/SevenProngHook.glb',
    photos: ['items/temu-seven-hook/product-1.jpg', 'items/temu-seven-hook/product-2.jpg', 'items/temu-seven-hook/product-3.jpg', 'items/temu-seven-hook/product-4.jpg', 'items/temu-seven-hook/product-5.jpg', 'items/temu-seven-hook/product-6.jpg', 'items/temu-seven-hook/SevenProngHook-three-quarter.png', 'items/temu-seven-hook/SevenProngHook-front.png', 'items/temu-seven-hook/SevenProngHook-back.png'],
    url: 'https://www.temu.com/fr/crochet-g-607645746483736.html',
    location: 'Sous le meuble haut cuisine, entre les plaques et l’évier',
    notes: 'Modèle blanc, sept griffes et bras articulé. Dimensions de la photo fabricant : 9 cm de large, 10 cm de haut, fixation 5 cm. Prix utilisateur 4,60 €. La fiche présente un lot de deux ; un crochet est représenté et placé dans la scène. Platine fixée à la sous-face de la planche basse à 153 cm, à gauche de la hotte.'
  },

  {
    id: 'clip-hanger-16', name: 'Cintre séchoir inox — 16 pinces', brand: 'AliExpress / A HAHAHA Store',
    category: 'storage', qty: 1, price: '7,39', dims: { w: 44.16, d: 1.16, h: 23.44 },
    glbPath: 'items/clip-hanger-16/ClipHanger16.glb',
    photos: ['items/clip-hanger-16/product-16-clips.jpg', 'items/clip-hanger-16/preview-three-quarter.png', 'items/clip-hanger-16/loaded-three-quarter.png'],
    url: 'https://fr.aliexpress.com/item/1005007724278509.html',
    location: 'MACKAPÄR — barre haute, près du mur',
    notes: 'Variante 16 clips sélectionnée dans Chrome. Prix affiché 7,39 €. Reconstitution légère en fil inox ; dimensions estimées depuis les photos. Trois tee-shirts noirs de l’inventaire suspendus aux pinces sur la barre haute du MACKAPÄR.'
  },
  {
    id: 'vileda-spray-one', name: 'Balai à plat vaporisateur 1-2-Spray ONE', brand: 'Vileda',
    category: 'bathroom', qty: 1, price: '21,99', dims: { w: 40, d: 14, h: 136.5 },
    glbPath: 'items/vileda-spray-one/ViledaSprayOne.glb',
    photos: ['items/vileda-spray-one/preview-three-quarter.png', 'items/vileda-spray-one/preview-front.png', 'items/vileda-spray-one/preview-back.png'],
    url: 'https://www.lidl.fr/p/vileda-balai-a-plat-vaporisateur-1-2-spray-one/p100408536',
    location: 'Placard SDB — côté gauche',
    notes: 'Reconstitution Blender d’après les photos produit : manche rouge, poignée à gâchette, réservoir gris amovible, articulation et housse microfibre blanche à fibres rouges. Hauteur Lidl 136,5 cm ; tête estimée à 40 × 14 cm. Rangé debout au sol, à gauche depuis la salle de bains, sous la tablette.'
  },
  {
    id: 'ikea-plogsvaeng', name: 'PLOGSVÄNG — rangement perforé blanc', brand: 'IKEA',
    category: 'bathroom', qty: 3, price: '0,49', dims: { w: 20, d: 15, h: 10 },
    glbPath: 'items/cleaning-accessories/plogsvaeng.glb',
    photos: ['items/cleaning-accessories/plogsvaeng-product.jpg', 'items/cleaning-accessories/plogsvaeng-product-2.jpg', 'items/cleaning-accessories/plogsvaeng-product-3.jpg', 'items/cleaning-accessories/plogsvaeng-product-4.jpg', 'items/cleaning-accessories/plogsvaeng-product-5.jpg', 'items/cleaning-accessories/plogsvaeng-product-6.jpg', 'items/cleaning-accessories/plogsvaeng-three-quarter.png', 'items/cleaning-accessories/plogsvaeng-front.png', 'items/cleaning-accessories/plogsvaeng-back.png'],
    url: 'https://www.ikea.com/fr/fr/p/plogsvaeng-rangement-blanc-20593454/',
    location: 'GREJIG du placard SDB droit, sous évier cuisine (avec une éponge magique) et DRÖNA SDB Est', notes: 'Référence IKEA 205.934.54. Dimensions fabricant 15 × 20 × 10 cm. Reconstitution Blender d’après les photos : fond fermé, parois perforées et bord supérieur.'
  },
  {
    id: 'temu-heart-sponge', name: 'Éponges cœur roses et rouges — lot de 10', brand: 'Temu',
    category: 'bathroom', qty: 1, price: '4,49', dims: { w: 9, d: 8.5, h: 3 },
    glbPath: 'items/cleaning-accessories/heart-sponge.glb',
    photos: ['items/cleaning-accessories/heart-sponge-product.jpg', 'items/cleaning-accessories/heart-sponge-three-quarter.png', 'items/cleaning-accessories/heart-sponge-front.png', 'items/cleaning-accessories/heart-sponge-back.png'],
    url: 'https://www.temu.com/fr/eponges-coeur-g-605625769644612.html',
    notes: '1 lot de 10 éponges à 4,49 € le lot (prix utilisateur). Modèle 3D et dimensions pour une seule éponge ; dimensions estimées à confirmer. Mousse rose et couche abrasive rouge en polyester, d’après les photos de la variante Love Cleaning Sponges 10 Pcs.'
  },
  {
    id: 'fish-toilet-brush-red', name: 'Brosse WC poisson avec distributeur — rouge/orange', brand: 'Generic',
    category: 'bathroom', qty: 1, price: '12,00', dims: { w: 11.2, d: 7.95, h: 42.8 },
    glbPath: 'items/cleaning-accessories/fish-toilet-brush.glb',
    photos: ['items/cleaning-accessories/fish-toilet-brush-product.jpg', 'items/cleaning-accessories/fish-toilet-brush-product-2.jpg', 'items/cleaning-accessories/fish-toilet-brush-product-3.jpg', 'items/cleaning-accessories/fish-toilet-brush-product-4.jpg', 'items/cleaning-accessories/fish-toilet-brush-product-5.jpg', 'items/cleaning-accessories/fish-toilet-brush-product-6.jpg', 'items/cleaning-accessories/fish-toilet-brush-product-7.jpg', 'items/cleaning-accessories/fish-toilet-brush-three-quarter.png', 'items/cleaning-accessories/fish-toilet-brush-front.png', 'items/cleaning-accessories/fish-toilet-brush-back.png'],
    url: 'https://www.amazon.fr/dp/B0H45FDHR4?th=1',
    notes: 'Variante rouge/orange demandée. Prix utilisateur 12 €. Reconstitution Blender d’après les photos Amazon : réservoir et bouton, tête poisson double face, support ventilé assorti. Dimensions estimées à confirmer ; brosse représentée rangée dans son support, avec animation de sortie et rangement de la brosse.'
  },
  ...householdShowcaseItems,
  {
    id: 'ushiro',
    referenceSheet: 'references/xray/ushiro-xray.png',
    name: 'Chien Ushiro (Shiba Inu)',
    brand: 'Animal',
    category: 'animals',
    qty: 1,
    dims: { w: 21.23, d: 45.37, h: 40 },
    glbPath: 'characters/ushiro/ushiro_alrig.glb',
    photos: ['characters/ushiro/three-quarter.png', 'characters/ushiro/front.png', 'characters/ushiro/back.png'],
    notes: `Shiba Inu : rig alRig (Sims 4) et animations Sims 4.`
  },
  // Imported household products and red hats.
  {"id": "spray-cleaner", "name": "Spray nettoyant", "brand": "", "category": "bathroom", "qty": 1, "dims": {"w": 14.18, "d": 6.59, "h": 29.37}, "glbPath": "items/spray-cleaner/SprayCleaner.glb", "photos": ["items/spray-cleaner/preview-three-quarter.png", "items/spray-cleaner/preview-front.png", "items/spray-cleaner/preview-back.png"], "notes": "Pulvérisateur texturé importé de Spray+cleaner.zip. Échelle estimée."},
  {"id": "transparent-spray-cleaner", "name": "Spray nettoyant transparent", "brand": "", "category": "bathroom", "qty": 1, "dims": {"w": 4.49, "d": 10.41, "h": 28.0}, "glbPath": "items/transparent-spray-cleaner/TransparentSprayCleaner.glb", "photos": ["items/transparent-spray-cleaner/preview-three-quarter.png", "items/transparent-spray-cleaner/preview-front.png", "items/transparent-spray-cleaner/preview-back.png"], "notes": "Flacon transparent, liquide rouge et gâchette rouge importés de cleaners.zip. Hauteur estimée de 28 cm."},
  {"id": "cream-jar", "glbPath": "items/cream-jar/CreamJar.glb", "dims": {"w": 5.51, "d": 5.56, "h": 3.43}, "name": "Crème en pot", "brand": "", "category": "bathroom", "qty": 1, "photos": ["items/cream-jar/preview-three-quarter.png", "items/cream-jar/preview-front.png", "items/cream-jar/preview-back.png"], "notes": "Contenant séparé du kit cosmétique ; dimensions estimées depuis le modèle source."},
  {"id": "cream-pump", "glbPath": "items/cream-pump/CreamPump.glb", "dims": {"w": 4.88, "d": 3.65, "h": 14.6}, "name": "Crème en distributeur", "brand": "", "category": "bathroom", "qty": 1, "photos": ["items/cream-pump/preview-three-quarter.png", "items/cream-pump/preview-front.png", "items/cream-pump/preview-back.png"], "notes": "Contenant séparé du kit cosmétique ; dimensions estimées depuis le modèle source. Un sur le Kallax Sud-Est."},
  {"id": "cream-bottle", "glbPath": "items/cream-bottle/CreamBottle.glb", "dims": {"w": 4.9, "d": 3.67, "h": 14.36}, "name": "Crème en bouteille", "brand": "", "category": "bathroom", "qty": 1, "photos": ["items/cream-bottle/preview-three-quarter.png", "items/cream-bottle/preview-front.png", "items/cream-bottle/preview-back.png"], "notes": "Contenant séparé du kit cosmétique ; dimensions estimées depuis le modèle source."},
  {"id": "axe-deodorant", "glbPath": "items/axe-deodorant/AxeDeodorant.glb", "dims": {"w": 3.15, "d": 3.17, "h": 14.49}, "name": "Déodorant en spray (Axe)", "brand": "Axe", "category": "bathroom", "qty": 1, "photos": ["items/axe-deodorant/preview-three-quarter.png", "items/axe-deodorant/preview-front.png", "items/axe-deodorant/preview-back.png"], "notes": "Contenant séparé du kit cosmétique ; dimensions estimées depuis le modèle source. Un sur le Kallax Sud-Est."},
  {"id": "cif-infinite-clean", "name": "Cif Infinite+Clean, spray nettoyant multi-surfaces citron, 280 ml", "brand": "Cif", "category": "bathroom", "qty": 3, "price": "3,79", "location": "DRÖNA SDB Ouest, case gauche sous le four et GREJIG du placard SDB droit", "dims": {"w": 5.6, "d": 5.8, "h": 28}, "glbPath": "items/cif-infinite-clean/CifInfiniteClean.glb", "photos": ["items/cif-infinite-clean/product-1.jpg", "items/cif-infinite-clean/product-2.jpg", "items/cif-infinite-clean/product-3.jpg", "items/cif-infinite-clean/product-4.jpg", "items/cif-infinite-clean/product-5.jpg", "items/cif-infinite-clean/product-6.jpg", "items/cif-infinite-clean/product-7.jpg", "items/cif-infinite-clean/preview-three-quarter.png", "items/cif-infinite-clean/preview-front.png", "items/cif-infinite-clean/preview-back.png"], "url": "https://www.amazon.fr/dp/B0DZ34BJ73?th=1", "notes": "Pulvérisateur Cif Infinite+Clean 280 ml spécifique, reconstitué dans Blender depuis les photos Amazon : flacon cylindrique transparent, tête blanche en sablier, gâchette encastrée et buse frontale. Étiquettes avant et arrière issues des photos du produit. Dimensions estimées. Un dans le DRÖNA SDB Ouest, un dans la case gauche du Kallax cuisine sous le four. Troisième exemplaire sur le GREJIG du placard SDB droit, entre PLOGSVÄNG et Javel W5."},
  {"id": "plastic-water-bottle", "name": "Bouteille d’eau en plastique", "brand": "", "category": "kitchen", "qty": 1, "dims": {"w": 7.9, "d": 7.72, "h": 24.81}, "glbPath": "items/plastic-water-bottle/PlasticWaterBottle.glb", "photos": ["items/plastic-water-bottle/preview-three-quarter.png", "items/plastic-water-bottle/preview-front.png", "items/plastic-water-bottle/preview-back.png"], "notes": "Bouteille nervurée avec bouchon. Échelle estimée."},
  {"id": "cap-red", "name": "Casquette rouge à coutures", "brand": "", "category": "clothing", "qty": 1, "dims": {"w": 26.8, "d": 18.73, "h": 10.24}, "glbPath": "items/cap-red/CapRed.glb", "photos": ["items/cap-red/preview-three-quarter.png", "items/cap-red/preview-front.png", "items/cap-red/preview-back.png"], "notes": "Casquette à visière et boucle métallique ; tissu recoloré en rouge, coutures et relief conservés."},
  {"id": "bob-red", "name": "Bob", "brand": "", "category": "clothing", "qty": 1, "dims": {"w": 24.46, "d": 25.34, "h": 23.0}, "glbPath": "items/bob-red/BobRed-preview-1024.glb", "photos": ["items/bob-red/preview-three-quarter.png", "items/bob-red/preview-front.png", "items/bob-red/preview-back.png"], "notes": "Bob souple rouge ; texture et coutures conservées."},
  {"id": "bob-droit-red", "name": "Bob droit", "brand": "", "category": "clothing", "qty": 1, "dims": {"w": 21.85, "d": 26.14, "h": 19.18}, "glbPath": "items/bob-droit-red/BobDroitRed-preview-2048.glb", "photos": ["items/bob-droit-red/preview-three-quarter.png", "items/bob-droit-red/preview-front.png", "items/bob-droit-red/preview-back.png"], "notes": "Bob droit rouge, modèle bucket_hat_gen8_thin_weld_toshitimo ; texture et coutures conservées."},

  { id: 'oyeet-nex-pro-ii', name: "OYeet MG-T1 NEX PRO II Pistolet de massage (Rouge) + socle", brand: 'OYeet', category: 'tech', qty: 1, dims: { w: 7.6, d: 11.4, h: 15.1 }, glbPath: 'items/oyeet-nex-pro-ii/OyeetNexProII.glb', photos: ['items/oyeet-nex-pro-ii/OyeetNexProII.png'], url: 'https://www.oyeet.com/collections/bestseller/products/oyeet-nex-pro-ii-massage-gun?variant=44646152241375', price: '299,00 $', notes: 'Pistolet de massage à percussion NEX Pro II (Rouge) avec tête plate en aluminium brossé et socle de charge USB-C' },
  { id: 'towel-set-red', name: "Ensemble de 10 serviettes de bain en corail (Rouge)", brand: 'MIANDUDU / Temu', category: 'bathroom', qty: 1, dims: { w: 34, d: 17, h: 22.8 }, glbPath: 'items/towel-set-red/TowelSetRed.glb', photos: ['items/towel-set-red/TowelSetRed.jpg'], url: 'https://www.temu.com/goods.html?goods_id=601100375828382&sku_id=17595819900821', price: '30,07', notes: 'Parure 10 pièces rouge corail : 2 grandes serviettes de bain (70×140 cm), 2 serviettes à mains (42×70 cm) et 4 petites serviettes/gants (35×35 cm)' },
  { id: 'heart-earbuds-red', name: "Écouteurs cœur lumineux (rouges)", brand: 'Temu', category: 'tech', qty: 1, dims: { w: 6, d: 6.2, h: 4.5 }, glbPath: 'items/heart-earbuds-red/HeartEarbudsRed.glb', photos: ['items/heart-earbuds-red/HeartEarbudsRed.jpg', 'items/heart-earbuds-red/HeartEarbudsRed_1.jpg', 'items/heart-earbuds-red/HeartEarbudsRed_2.jpg'], url: 'https://www.temu.com/fr/%C3%A9couteurs--fil--color%C3%A9s--de-c%C5%93ur--auriculaires-avec-r%C3%A9duction-active-du-bruit-%C3%A9couteurs-bluetooth-%C3%A9l%C3%A9gants--cadeau-pour-filles-g-607070992621348.html', price: '11,10', notes: 'Écouteurs sans fil intra-auriculaires en forme de cœur rouge avec contour LED bleu et boîtier noir à afficheur LED 99' },
  { id: 'wy008-3', name: "WY008-3 Porte-serviettes mural pliable avec barres et crochets, 40 cm", brand: 'AliExpress', category: 'bathroom', qty: 1, dims: { w: 40, d: 22, h: 25 }, glbPath: 'items/wy008-3/Wy0083.glb', photos: ['items/wy008-3/Wy0083.jpg', 'items/wy008-3/Wy0083_2.jpg', 'items/wy008-3/Wy0083_3.jpg'], url: 'https://fr.aliexpress.com/item/1005006738372455.html', price: '25,19', notes: 'Porte-serviettes / sèche-serviette mural double pliable (40 cm) avec étagère haute, barre basse et 7 crochets' },
  { id: 'citronhaj00553227', name: "CITRONHAJ salière/poivrière, verre transparent/acier inoxydable, 12 cm", brand: 'IKEA', category: 'kitchen', qty: 1, dims: { w: 4.2, d: 4.2, h: 12.2 }, glbPath: 'items/citronhaj00553227/Citronhaj00553227.glb', photos: ['items/citronhaj00553227/Citronhaj00553227.jpg', 'items/citronhaj00553227/Citronhaj00553227_1.jpg', 'items/citronhaj00553227/Citronhaj00553227_2.jpg', 'items/citronhaj00553227/Citronhaj00553227_3.jpg', 'items/citronhaj00553227/Citronhaj00553227_4.jpg', 'items/citronhaj00553227/Citronhaj00553227_5.jpg', 'items/citronhaj00553227/Citronhaj00553227_6.jpg', 'items/citronhaj00553227/Citronhaj00553227_7.jpg', 'items/citronhaj00553227/Citronhaj00553227_8.jpg', 'items/citronhaj00553227/Citronhaj00553227_9.jpg', 'items/citronhaj00553227/Citronhaj00553227_10.jpg', 'items/citronhaj00553227/Citronhaj00553227_11.jpg'], url: 'https://www.ikea.com/fr/fr/p/citronhaj-saliere-poivriere-verre-transparent-acier-inoxydable-00553227/', price: '3,99', notes: '' },
  { id: 'citronhaj40553211', name: "CITRONHAJ salière/poivrière, verre transparent/acier inoxydable, 8 cm", brand: 'IKEA', category: 'kitchen', qty: 1, dims: { w: 4.2, d: 4.2, h: 8.2 }, glbPath: 'items/citronhaj40553211/Citronhaj40553211.glb', photos: ['items/citronhaj40553211/Citronhaj40553211.jpg', 'items/citronhaj40553211/Citronhaj40553211_1.jpg', 'items/citronhaj40553211/Citronhaj40553211_2.jpg', 'items/citronhaj40553211/Citronhaj40553211_3.jpg', 'items/citronhaj40553211/Citronhaj40553211_4.jpg', 'items/citronhaj40553211/Citronhaj40553211_5.jpg', 'items/citronhaj40553211/Citronhaj40553211_6.jpg', 'items/citronhaj40553211/Citronhaj40553211_7.jpg', 'items/citronhaj40553211/Citronhaj40553211_8.jpg'], url: 'https://www.ikea.com/fr/fr/p/citronhaj-saliere-poivriere-verre-transparent-acier-inoxydable-40553211/', price: '2,99', notes: '' },
  {
    id: 'saladier-rouge',
    name: 'Saladier rouge en plastique — Ø 20 × 8 cm',
    brand: '',
    category: 'kitchen',
    qty: 1,
    location: 'Cuisine — sur les plaques à induction',
    dims: { w: 20, d: 20, h: 8 },
    glbPath: 'items/saladier-rouge/SaladierRouge.glb',
    photos: [
      'items/saladier-rouge/preview-three-quarter.png',
      'items/saladier-rouge/preview-front.png',
      'items/saladier-rouge/preview-back.png',
    ],
    tags: ['saladier', 'rouge', 'plastique', 'cuisine'],
    notes: 'Saladier rouge en plastique de 20 cm de diamètre, 8 cm de hauteur et cercle-socle de 9 cm de diamètre. Modèle 3D GLB généré dans Blender et posé sur les plaques à induction.',
  },
  {
    id: 'shoe-hat-rack',
    name: 'Étagère à chaussures autoportante avec porte-manteaux et crochets',
    brand: 'Temu',
    category: 'storage',
    qty: 1,
    dims: { w: SHOE_HAT_RACK.width, d: SHOE_HAT_RACK.depth, h: SHOE_HAT_RACK.height },
    notes: 'Portant tubulaire noir, étagères à chaussures et crochets sur deux rangées. Support des huit casquettes, contre le mur est près du Kallax sud-est. Dimensions du modèle 3D.',
    glbPath: 'items/shoe-hat-rack/shoe-hat-rack.glb',
    description: 'Étagère autoportante à 5 niveaux pour chaussures, chapeaux et manteaux, avec crochets multiples. Référence Temu 605504638125458.',
    url: 'https://www.temu.com/fr/g-605504638125458.html',
    photos: ['items/shoe-hat-rack/shoe-hat-rack-temu.jpg'],
    price: "19,99"
  },
  {id:"raskog30586783",name:"RÅSKOG desserte, blanc, 35x45x77 cm",brand:"IKEA",category:"decor",qty:1,dims:{w:45,d:35,h:77},glbPath:"items/raskog30586783/Raskog30586783.glb",photos:["items/raskog30586783/Raskog30586783.jpg","items/raskog30586783/Raskog30586783_1.jpg","items/raskog30586783/Raskog30586783_2.jpg","items/raskog30586783/Raskog30586783_3.jpg","items/raskog30586783/Raskog30586783_4.jpg","items/raskog30586783/Raskog30586783_5.jpg","items/raskog30586783/Raskog30586783_6.jpg","items/raskog30586783/Raskog30586783_7.jpg","items/raskog30586783/Raskog30586783_8.jpg"],url:"https://www.ikea.com/fr/fr/p/raskog-desserte-blanc-30586783/",price:"29,99",notes:""},
  {id:"boholmen99157501",name:"BOHOLMEN évier intégré, 1 bac, acier inoxydable, 47x30 cm",brand:"IKEA",category:"decor",qty:1,dims:{w:10,d:46.6,h:16},glbPath:"items/boholmen99157501/Boholmen99157501.glb",photos:["items/boholmen99157501/Boholmen99157501.jpg","items/boholmen99157501/Boholmen99157501_1.jpg","items/boholmen99157501/Boholmen99157501_2.jpg","items/boholmen99157501/Boholmen99157501_3.jpg","items/boholmen99157501/Boholmen99157501_4.jpg","items/boholmen99157501/Boholmen99157501_5.jpg","items/boholmen99157501/Boholmen99157501_6.jpg","items/boholmen99157501/Boholmen99157501_7.jpg","items/boholmen99157501/Boholmen99157501_8.jpg","items/boholmen99157501/Boholmen99157501_9.jpg","items/boholmen99157501/Boholmen99157501_10.jpg","items/boholmen99157501/Boholmen99157501_11.jpg","items/boholmen99157501/Boholmen99157501_12.jpg"],url:"https://www.ikea.com/fr/fr/p/boholmen-evier-integre-1-bac-acier-inoxydable-s99157501/",price:"",notes:""},
  {id:"utdrag10389142",name:"UTDRAG Hotte aspirante intégrée, acier inoxydable",brand:"IKEA",category:"decor",qty:1,dims:{w:60,d:10,h:21.5},glbPath:"items/utdrag10389142/Utdrag10389142.glb",photos:["items/utdrag10389142/Utdrag10389142.jpg","items/utdrag10389142/Utdrag10389142_1.jpg","items/utdrag10389142/Utdrag10389142_2.jpg","items/utdrag10389142/Utdrag10389142_3.jpg","items/utdrag10389142/Utdrag10389142_4.jpg","items/utdrag10389142/Utdrag10389142_5.jpg","items/utdrag10389142/Utdrag10389142_6.jpg","items/utdrag10389142/Utdrag10389142_7.jpg","items/utdrag10389142/Utdrag10389142_8.jpg"],url:"https://www.ikea.com/fr/fr/p/utdrag-hotte-aspirante-integree-acier-inoxydable-10389142/",price:"",notes:""},
  {id:"valbildad20467592",name:"VÄLBILDAD Table de cuisson induction, IKEA 300 noir, 29 cm",brand:"IKEA",category:"decor",qty:1,dims:{w:29,d:52,h:5.8},glbPath:"items/valbildad20467592/Valbildad20467592.glb",photos:["items/valbildad20467592/Valbildad20467592.jpg","items/valbildad20467592/Valbildad20467592_1.jpg","items/valbildad20467592/Valbildad20467592_2.jpg","items/valbildad20467592/Valbildad20467592_3.jpg","items/valbildad20467592/Valbildad20467592_4.jpg","items/valbildad20467592/Valbildad20467592_5.jpg","items/valbildad20467592/Valbildad20467592_6.jpg","items/valbildad20467592/Valbildad20467592_7.jpg","items/valbildad20467592/Valbildad20467592_8.jpg","items/valbildad20467592/Valbildad20467592_9.jpg","items/valbildad20467592/Valbildad20467592_10.jpg","items/valbildad20467592/Valbildad20467592_11.jpg","items/valbildad20467592/Valbildad20467592_12.jpg","items/valbildad20467592/Valbildad20467592_13.jpg"],url:"https://www.ikea.com/fr/fr/p/vaelbildad-plaque-de-cuisson-a-induction-ikea-300-noir-20467592/",price:"",notes:""},
  {id:"metod50205532",name:"METOD Rangement mural, blanc, 40x37x100 cm",brand:"IKEA",category:"storage",qty:1,dims:{w:40,d:37,h:100},glbPath:"items/metod50205532/Metod50205532.glb",photos:["items/metod50205532/Metod50205532.jpg","items/metod50205532/Metod50205532_3d_preview.png"],url:"https://www.ikea.com/fr/fr/p/metod-rangement-mural-blanc-50205532/",price:"30",notes:"Structure élément mural blanc, meuble haut cuisine posé horizontalement au-dessus du plan de travail"},
  {id:"havback49514017",name:"HAVBÄCK / ORRSJÖN meuble avec tiroirs/vasque/mitigeur, blanc, 62x49x69 cm",brand:"IKEA",category:"decor",qty:1,dims:{w:62.3,d:49.4,h:69.2},glbPath:"items/havback49514017/Havback49514017.glb",photos:["items/havback49514017/Havback49514017.jpg","items/havback49514017/Havback49514017_1.jpg","items/havback49514017/Havback49514017_2.jpg","items/havback49514017/Havback49514017_3.jpg","items/havback49514017/Havback49514017_4.jpg","items/havback49514017/Havback49514017_5.jpg","items/havback49514017/Havback49514017_6.jpg","items/havback49514017/Havback49514017_7.jpg","items/havback49514017/Havback49514017_8.jpg","items/havback49514017/Havback49514017_9.jpg","items/havback49514017/Havback49514017_10.jpg","items/havback49514017/Havback49514017_11.jpg","items/havback49514017/Havback49514017_12.jpg","items/havback49514017/Havback49514017_13.jpg","items/havback49514017/Havback49514017_14.jpg","items/havback49514017/Havback49514017_15.jpg","items/havback49514017/Havback49514017_16.jpg","items/havback49514017/Havback49514017_17.jpg","items/havback49514017/Havback49514017_18.jpg","items/havback49514017/Havback49514017_19.jpg","items/havback49514017/Havback49514017_20.jpg","items/havback49514017/Havback49514017_21.jpg","items/havback49514017/Havback49514017_22.jpg","items/havback49514017/Havback49514017_23.jpg"],url:"https://www.ikea.com/fr/fr/p/havbaeck-orrsjoen-meuble-avec-tiroirs-vasque-mitigeur-blanc-s49514017/",price:"",notes:""},
  {id:"vallamosse10349660",name:"VALLAMOSSE Barre avec douchette haut réglable, chromé",brand:"IKEA",category:"decor",qty:1,dims:{w:10,d:10,h:62000},glbPath:"items/vallamosse10349660/Vallamosse10349660.glb",photos:["items/vallamosse10349660/Vallamosse10349660.jpg","items/vallamosse10349660/Vallamosse10349660_1.jpg","items/vallamosse10349660/Vallamosse10349660_2.jpg","items/vallamosse10349660/Vallamosse10349660_3.jpg","items/vallamosse10349660/Vallamosse10349660_4.jpg","items/vallamosse10349660/Vallamosse10349660_5.jpg","items/vallamosse10349660/Vallamosse10349660_6.jpg","items/vallamosse10349660/Vallamosse10349660_7.jpg","items/vallamosse10349660/Vallamosse10349660_8.jpg","items/vallamosse10349660/Vallamosse10349660_9.jpg"],url:"https://www.ikea.com/fr/fr/p/vallamosse-barre-avec-douchette-haut-reglable-chrome-10349660/",price:"",notes:""},
  {id:"brogrund70333982",name:"BROGRUND étagère murale ou porte",brand:"IKEA",category:"decor",qty:1,dims:{w:67,d:27,h:10},glbPath:"items/brogrund70333982/Brogrund70333982.glb",photos:["items/brogrund70333982/Brogrund70333982.jpg","items/brogrund70333982/Brogrund70333982_1.jpg","items/brogrund70333982/Brogrund70333982_2.jpg","items/brogrund70333982/Brogrund70333982_3.jpg","items/brogrund70333982/Brogrund70333982_4.jpg","items/brogrund70333982/Brogrund70333982_5.jpg","items/brogrund70333982/Brogrund70333982_6.jpg","items/brogrund70333982/Brogrund70333982_7.jpg","items/brogrund70333982/Brogrund70333982_8.jpg","items/brogrund70333982/Brogrund70333982_9.jpg","items/brogrund70333982/Brogrund70333982_10.jpg"],url:"https://www.ikea.com/fr/fr/p/brogrund-etagere-murale-ou-porte-serviettes-acier-inoxydable-70333982/",price:"",notes:""},
  {id:"brogrund30328534",name:"BROGRUND Barre porte",brand:"IKEA",category:"decor",qty:1,dims:{w:10,d:67,h:10},glbPath:"items/brogrund30328534/Brogrund30328534.glb",photos:["items/brogrund30328534/Brogrund30328534.jpg","items/brogrund30328534/Brogrund30328534_1.jpg","items/brogrund30328534/Brogrund30328534_2.jpg","items/brogrund30328534/Brogrund30328534_3.jpg","items/brogrund30328534/Brogrund30328534_4.jpg","items/brogrund30328534/Brogrund30328534_5.jpg","items/brogrund30328534/Brogrund30328534_6.jpg","items/brogrund30328534/Brogrund30328534_7.jpg","items/brogrund30328534/Brogrund30328534_8.jpg","items/brogrund30328534/Brogrund30328534_9.jpg","items/brogrund30328534/Brogrund30328534_10.jpg","items/brogrund30328534/Brogrund30328534_11.jpg","items/brogrund30328534/Brogrund30328534_12.jpg"],url:"https://www.ikea.com/fr/fr/p/brogrund-barre-porte-serviettes-acier-inoxydable-30328534/",price:"",notes:""},
  {id:"lillviken20317852",name:"LILLVIKEN bouchon",brand:"IKEA",category:"decor",qty:1,dims:{w:10,d:10,h:8},glbPath:"items/lillviken20317852/Lillviken20317852.glb",photos:["items/lillviken20317852/Lillviken20317852.jpg","items/lillviken20317852/Lillviken20317852_1.jpg","items/lillviken20317852/Lillviken20317852_2.jpg","items/lillviken20317852/Lillviken20317852_3.jpg","items/lillviken20317852/Lillviken20317852_4.jpg","items/lillviken20317852/Lillviken20317852_5.jpg","items/lillviken20317852/Lillviken20317852_6.jpg","items/lillviken20317852/Lillviken20317852_7.jpg"],url:"https://www.ikea.com/fr/fr/p/lillviken-bouchon-20317852/",price:"",notes:""},
  {id:"vallamosse10349655",name:"VALLAMOSSE Mitigeur thermostatique pour douche, chromé, 150 mm",brand:"IKEA",category:"decor",qty:1,dims:{w:26500,d:10000,h:10},glbPath:"items/vallamosse10349655/Vallamosse10349655.glb",photos:["items/vallamosse10349655/Vallamosse10349655.jpg","items/vallamosse10349655/Vallamosse10349655_1.jpg","items/vallamosse10349655/Vallamosse10349655_2.jpg","items/vallamosse10349655/Vallamosse10349655_3.jpg","items/vallamosse10349655/Vallamosse10349655_4.jpg","items/vallamosse10349655/Vallamosse10349655_5.jpg"],url:"https://www.ikea.com/fr/fr/p/vallamosse-mitigeur-thermostatique-pour-douche-chrome-10349655/",price:"",notes:""},
  {id:"nissedal30320321",name:"NISSEDAL Miroir, noir, 40x150 cm, sans plomb",brand:"IKEA",category:"decor",qty:1,dims:{w:40,d:10,h:150},glbPath:"items/nissedal30320321/Nissedal30320321.glb",photos:["items/nissedal30320321/Nissedal30320321.jpg","items/nissedal30320321/Nissedal30320321_1.jpg","items/nissedal30320321/Nissedal30320321_2.jpg","items/nissedal30320321/Nissedal30320321_3.jpg","items/nissedal30320321/Nissedal30320321_4.jpg","items/nissedal30320321/Nissedal30320321_5.jpg","items/nissedal30320321/Nissedal30320321_6.jpg","items/nissedal30320321/Nissedal30320321_7.jpg","items/nissedal30320321/Nissedal30320321_8.jpg","items/nissedal30320321/Nissedal30320321_9.jpg","items/nissedal30320321/Nissedal30320321_10.jpg","items/nissedal30320321/Nissedal30320321_11.jpg","items/nissedal30320321/Nissedal30320321_12.jpg","items/nissedal30320321/Nissedal30320321_13.jpg","items/nissedal30320321/Nissedal30320321_14.jpg"],url:"https://www.ikea.com/fr/fr/p/nissedal-miroir-noir-30320321/",price:"",notes:""},
  {id:"nissedal70320319",name:"NISSEDAL Miroir, noir, 65x150 cm, sans plomb",brand:"IKEA",category:"decor",qty:1,dims:{w:65,d:10,h:150},glbPath:"items/nissedal70320319/Nissedal70320319.glb",photos:["items/nissedal70320319/Nissedal70320319.jpg","items/nissedal70320319/Nissedal70320319_1.jpg","items/nissedal70320319/Nissedal70320319_2.jpg","items/nissedal70320319/Nissedal70320319_3.jpg","items/nissedal70320319/Nissedal70320319_4.jpg","items/nissedal70320319/Nissedal70320319_5.jpg","items/nissedal70320319/Nissedal70320319_6.jpg","items/nissedal70320319/Nissedal70320319_7.jpg","items/nissedal70320319/Nissedal70320319_8.jpg","items/nissedal70320319/Nissedal70320319_9.jpg","items/nissedal70320319/Nissedal70320319_10.jpg","items/nissedal70320319/Nissedal70320319_11.jpg","items/nissedal70320319/Nissedal70320319_12.jpg","items/nissedal70320319/Nissedal70320319_13.jpg"],url:"https://www.ikea.com/fr/fr/p/nissedal-miroir-noir-70320319/",price:"",notes:""},
  {id:"tisken40381253",name:"TISKEN Panier à ventouse, blanc",brand:"IKEA",category:"decor",qty:1,dims:{w:28,d:17,h:17},glbPath:"items/tisken40381253/Tisken40381253.glb",photos:["items/tisken40381253/Tisken40381253.jpg","items/tisken40381253/Tisken40381253_1.jpg","items/tisken40381253/Tisken40381253_2.jpg","items/tisken40381253/Tisken40381253_3.jpg","items/tisken40381253/Tisken40381253_4.jpg","items/tisken40381253/Tisken40381253_5.jpg","items/tisken40381253/Tisken40381253_6.jpg","items/tisken40381253/Tisken40381253_7.jpg","items/tisken40381253/Tisken40381253_8.jpg","items/tisken40381253/Tisken40381253_9.jpg","items/tisken40381253/Tisken40381253_10.jpg","items/tisken40381253/Tisken40381253_11.jpg","items/tisken40381253/Tisken40381253_12.jpg"],url:"https://www.ikea.com/fr/fr/p/tisken-panier-a-ventouse-blanc-40381253/",price:"",notes:""},
  {id:"vathult40467548",name:"VÅTHULT Éclairage LED élément/miroir, couleur aluminium, 350 mm",brand:"IKEA",category:"bathroom",qty:1,dims:{w:35,d:12,h:3.3},glbPath:"items/vathult40467548/Vathult40467548.glb",photos:["items/vathult40467548/Vathult40467548.jpg","items/vathult40467548/Vathult40467548_1.jpg","items/vathult40467548/Vathult40467548_2.jpg","items/vathult40467548/Vathult40467548_3.jpg"],url:"https://www.ikea.com/fr/fr/p/vathult-eclairage-led-element-miroir-couleur-aluminium-40467548/",price:"",notes:""},
  {id:"klyket50503598",name:"KLYKET Crochet pliant, aluminium/beige",brand:"IKEA",category:"furniture",qty:1,dims:{w:10,d:8.5,h:9},glbPath:"items/klyket50503598/Klyket50503598.glb",photos:["items/klyket50503598/Klyket50503598.jpg","items/klyket50503598/Klyket50503598_1.jpg","items/klyket50503598/Klyket50503598_2.jpg","items/klyket50503598/Klyket50503598_3.jpg","items/klyket50503598/Klyket50503598_4.jpg","items/klyket50503598/Klyket50503598_5.jpg","items/klyket50503598/Klyket50503598_6.jpg","items/klyket50503598/Klyket50503598_7.jpg","items/klyket50503598/Klyket50503598_8.jpg","items/klyket50503598/Klyket50503598_9.jpg","items/klyket50503598/Klyket50503598_10.jpg","items/klyket50503598/Klyket50503598_11.jpg","items/klyket50503598/Klyket50503598_12.jpg","items/klyket50503598/Klyket50503598_13.jpg","items/klyket50503598/Klyket50503598_14.jpg"],url:"https://www.ikea.com/fr/fr/p/klyket-crochet-pliant-aluminium-beige-50503598/",price:"",notes:""},
  {id:"enudden60251665",name:"ENUDDEN Patère pour porte, blanc",brand:"IKEA",category:"furniture",qty:1,dims:{w:35,d:10,h:13},glbPath:"items/enudden60251665/Enudden60251665.glb",photos:["items/enudden60251665/Enudden60251665.jpg","items/enudden60251665/Enudden60251665_1.jpg","items/enudden60251665/Enudden60251665_2.jpg","items/enudden60251665/Enudden60251665_3.jpg"],url:"https://www.ikea.com/fr/fr/p/enudden-patere-pour-porte-blanc-60251665/",price:"",notes:""},
  {id:"ikea20480013",name:"IKEA 365+ bouteille à eau, gris foncé, 0.5 l",brand:"IKEA",category:"storage",qty:1,dims:{w:10,d:10,h:24},glbPath:"items/ikea20480013/Ikea20480013.glb",photos:["items/ikea20480013/Ikea20480013.jpg","items/ikea20480013/Ikea20480013_1.jpg","items/ikea20480013/Ikea20480013_2.jpg","items/ikea20480013/Ikea20480013_3.jpg","items/ikea20480013/Ikea20480013_4.jpg","items/ikea20480013/Ikea20480013_5.jpg","items/ikea20480013/Ikea20480013_6.jpg"],url:"https://www.ikea.com/fr/fr/p/ikea-365-bouteille-a-eau-gris-fonce-20480013/",price:"",notes:""},
  {id:"uppdatera40546471",name:"UPPDATERA boîte, blanc, 34x24 cm",brand:"IKEA",category:"storage",qty:1,dims:{w:33.5,d:24,h:14.5},glbPath:"items/uppdatera40546471/Uppdatera40546471.glb",photos:["items/uppdatera40546471/Uppdatera40546471.jpg","items/uppdatera40546471/Uppdatera40546471_1.jpg","items/uppdatera40546471/Uppdatera40546471_2.jpg","items/uppdatera40546471/Uppdatera40546471_3.jpg","items/uppdatera40546471/Uppdatera40546471_4.jpg","items/uppdatera40546471/Uppdatera40546471_5.jpg","items/uppdatera40546471/Uppdatera40546471_6.jpg","items/uppdatera40546471/Uppdatera40546471_7.jpg","items/uppdatera40546471/Uppdatera40546471_8.jpg"],url:"https://www.ikea.com/fr/fr/p/uppdatera-boite-blanc-40546471/",price:"",notes:""},
  {id:"storavan80423816",name:"STORAVAN Brosse pour WC, blanc/noir",brand:"IKEA",category:"bathroom",qty:1,dims:{w:10,d:10,h:10},glbPath:"items/storavan80423816/Storavan80423816.glb",photos:["items/storavan80423816/Storavan80423816.jpg","items/storavan80423816/Storavan80423816_1.jpg","items/storavan80423816/Storavan80423816_2.jpg"],url:"https://www.ikea.com/fr/fr/p/storavan-brosse-pour-wc-blanc-noir-80423816/",price:"",notes:""},
  {id:"sekiner60498110",name:"SEKINER crochet pour porte, blanc",brand:"IKEA",category:"furniture",qty:1,dims:{w:2.5,d:6.5,h:9},glbPath:"items/sekiner60498110/Sekiner60498110.glb",photos:["items/sekiner60498110/Sekiner60498110.jpg","items/sekiner60498110/Sekiner60498110_1.jpg","items/sekiner60498110/Sekiner60498110_2.jpg","items/sekiner60498110/Sekiner60498110_3.jpg","items/sekiner60498110/Sekiner60498110_4.jpg","items/sekiner60498110/Sekiner60498110_5.jpg","items/sekiner60498110/Sekiner60498110_6.jpg","items/sekiner60498110/Sekiner60498110_7.jpg","items/sekiner60498110/Sekiner60498110_8.jpg","items/sekiner60498110/Sekiner60498110_9.jpg","items/sekiner60498110/Sekiner60498110_10.jpg","items/sekiner60498110/Sekiner60498110_11.jpg","items/sekiner60498110/Sekiner60498110_12.jpg","items/sekiner60498110/Sekiner60498110_13.jpg"],url:"https://www.ikea.com/fr/fr/p/sekiner-crochet-pour-porte-blanc-60498110/",price:"",notes:""},
  {id:"myggspray70604186",name:"MYGGSPRAY détecteur de mouvement sans fil, connecté",brand:"IKEA",category:"tech",qty:1,dims:{w:4000,d:10,h:10},glbPath:"items/myggspray70604186/Myggspray70604186.glb",photos:["items/myggspray70604186/Myggspray70604186.jpg","items/myggspray70604186/Myggspray70604186_1.jpg","items/myggspray70604186/Myggspray70604186_2.jpg","items/myggspray70604186/Myggspray70604186_3.jpg"],url:"https://www.ikea.com/fr/fr/p/myggspray-detecteur-de-mouvement-sans-fil-connecte-70604186/",price:"",notes:""},
  {id:"dirigera10503406",name:"DIRIGERA passerelle pour produits connectés, blanc connecté",brand:"IKEA",category:"tech",qty:1,dims:{w:10,d:10,h:2.73},glbPath:"items/dirigera10503406/Dirigera10503406.glb",photos:["items/dirigera10503406/Dirigera10503406.jpg","items/dirigera10503406/Dirigera10503406_1.jpg","items/dirigera10503406/Dirigera10503406_2.jpg","items/dirigera10503406/Dirigera10503406_3.jpg","items/dirigera10503406/Dirigera10503406_4.jpg","items/dirigera10503406/Dirigera10503406_5.jpg"],url:"https://www.ikea.com/fr/fr/p/dirigera-passerelle-pour-produits-connectes-blanc-connecte-10503406/",price:"",notes:""},
  {id:"kabbleka10609667",name:"KABBLEKA baguette lum LED av connect USB, couleur ajustable, 3 m",brand:"IKEA",category:"tech",qty:1,dims:{w:10,d:300,h:10},glbPath:"items/kabbleka10609667/Kabbleka10609667.glb",photos:["items/kabbleka10609667/Kabbleka10609667.jpg","items/kabbleka10609667/Kabbleka10609667_1.jpg","items/kabbleka10609667/Kabbleka10609667_2.jpg","items/kabbleka10609667/Kabbleka10609667_3.jpg","items/kabbleka10609667/Kabbleka10609667_4.jpg","items/kabbleka10609667/Kabbleka10609667_5.jpg","items/kabbleka10609667/Kabbleka10609667_6.jpg","items/kabbleka10609667/Kabbleka10609667_7.jpg","items/kabbleka10609667/Kabbleka10609667_8.jpg","items/kabbleka10609667/Kabbleka10609667_9.jpg"],url:"https://www.ikea.com/fr/fr/p/kabbleka-baguette-lum-led-av-connect-usb-couleur-ajustable-10609667/",price:"",notes:""},
  {id:"bilresa70604172",name:"BILRESA télécommande, blanc connecté/molette",brand:"IKEA",category:"tech",qty:1,dims:{w:4500,d:7000,h:2000},glbPath:"items/bilresa70604172/Bilresa70604172.glb",photos:["items/bilresa70604172/Bilresa70604172.jpg","items/bilresa70604172/Bilresa70604172_1.jpg","items/bilresa70604172/Bilresa70604172_2.jpg","items/bilresa70604172/Bilresa70604172_3.jpg"],url:"https://www.ikea.com/fr/fr/p/bilresa-telecommande-blanc-connecte-molette-70604172/",price:"",notes:""},
  {id:"kolvatten00594176",name:"KÖLVATTEN éclairage LED avec capteur, gris/à pile, 30 cm",brand:"IKEA",category:"tech",qty:1,dims:{w:10,d:30,h:2},glbPath:"items/kolvatten00594176/Kolvatten00594176.glb",photos:["items/kolvatten00594176/Kolvatten00594176.jpg","items/kolvatten00594176/Kolvatten00594176_1.jpg","items/kolvatten00594176/Kolvatten00594176_2.jpg","items/kolvatten00594176/Kolvatten00594176_3.jpg","items/kolvatten00594176/Kolvatten00594176_4.jpg","items/kolvatten00594176/Kolvatten00594176_5.jpg","items/kolvatten00594176/Kolvatten00594176_6.jpg"],url:"https://www.ikea.com/fr/fr/p/koelvatten-eclairage-led-avec-capteur-gris-a-pile-00594176/",price:"",notes:"Angle bas meuble haut cuisine et mur ouest, au-dessus du plan de travail. Éclairage LED vers le bas avec capteur de présence."},
  {id:"tasjon80392023",name:"TÅSJÖN mules, blanc, L/XL",brand:"IKEA",category:"bathroom",qty:1,dims:{w:10,d:29,h:10},glbPath:"items/tasjon80392023/Tasjon80392023.glb",photos:["items/tasjon80392023/Tasjon80392023.jpg","items/tasjon80392023/Tasjon80392023_1.jpg","items/tasjon80392023/Tasjon80392023_2.jpg","items/tasjon80392023/Tasjon80392023_3.jpg"],url:"https://www.ikea.com/fr/fr/p/tasjoen-mules-blanc-80392023/",price:"2,99",notes:""},
  {id:"rinnig30407814",name:"RINNIG brosse à vaisselle, gris",brand:"IKEA",category:"bathroom",qty:1,dims:{w:10,d:29,h:10},glbPath:"items/rinnig30407814/Rinnig30407814.glb",photos:["items/rinnig30407814/Rinnig30407814.jpg","items/rinnig30407814/Rinnig30407814_1.jpg","items/rinnig30407814/Rinnig30407814_2.jpg","items/rinnig30407814/Rinnig30407814_3.jpg","items/rinnig30407814/Rinnig30407814_4.jpg","items/rinnig30407814/Rinnig30407814_5.jpg","items/rinnig30407814/Rinnig30407814_6.jpg"],url:"https://www.ikea.com/fr/fr/p/rinnig-brosse-a-vaisselle-gris-30407814/",price:"",notes:""},
  {id:"middagsmat60463714",name:"MIDDAGSMAT casserole avec couvercle, revêtement anti",brand:"IKEA",category:"storage",qty:1,dims:{w:10,d:10,h:15},glbPath:"items/middagsmat60463714/Middagsmat60463714.glb",photos:["items/middagsmat60463714/Middagsmat60463714.jpg","items/middagsmat60463714/Middagsmat60463714_1.jpg","items/middagsmat60463714/Middagsmat60463714_2.jpg","items/middagsmat60463714/Middagsmat60463714_3.jpg","items/middagsmat60463714/Middagsmat60463714_4.jpg","items/middagsmat60463714/Middagsmat60463714_5.jpg","items/middagsmat60463714/Middagsmat60463714_6.jpg","items/middagsmat60463714/Middagsmat60463714_7.jpg","items/middagsmat60463714/Middagsmat60463714_8.jpg","items/middagsmat60463714/Middagsmat60463714_9.jpg","items/middagsmat60463714/Middagsmat60463714_10.jpg","items/middagsmat60463714/Middagsmat60463714_11.jpg","items/middagsmat60463714/Middagsmat60463714_12.jpg","items/middagsmat60463714/Middagsmat60463714_13.jpg","items/middagsmat60463714/Middagsmat60463714_14.jpg","items/middagsmat60463714/Middagsmat60463714_15.jpg"],url:"https://www.ikea.com/fr/fr/p/middagsmat-casserole-avec-couvercle-revetement-anti-adherent-verre-transparent-acier-inoxydable-60463714/",price:"",notes:""},
  {id:"annons80298474",name:"ANNONS Faitout avec couvercle, verre, acier inoxydable",brand:"IKEA",category:"storage",qty:1,dims:{w:10,d:10,h:10},glbPath:"items/annons80298474/Annons80298474.glb",photos:["items/annons80298474/Annons80298474.jpg","items/annons80298474/Annons80298474_1.jpg","items/annons80298474/Annons80298474_2.jpg","items/annons80298474/Annons80298474_3.jpg","items/annons80298474/Annons80298474_4.jpg","items/annons80298474/Annons80298474_5.jpg","items/annons80298474/Annons80298474_6.jpg","items/annons80298474/Annons80298474_7.jpg","items/annons80298474/Annons80298474_8.jpg","items/annons80298474/Annons80298474_9.jpg","items/annons80298474/Annons80298474_10.jpg","items/annons80298474/Annons80298474_11.jpg","items/annons80298474/Annons80298474_12.jpg","items/annons80298474/Annons80298474_13.jpg"],url:"https://www.ikea.com/fr/fr/p/annons-faitout-avec-couvercle-verre-acier-inoxydable-80298474/",price:"",notes:""},
  {id:"rensare10482036",name:"RENSARE Sac imperméable, 16x12x24 cm/2.5 l",brand:"IKEA",category:"storage",qty:1,dims:{w:10,d:12,h:24},photos:["items/rensare10482036/Rensare10482036.jpg","items/rensare10482036/Rensare10482036_1.jpg","items/rensare10482036/Rensare10482036_2.jpg","items/rensare10482036/Rensare10482036_3.jpg"],url:"https://www.ikea.com/fr/fr/p/rensare-sac-impermeable-10482036/",price:"",notes:""},
  {id:"pepprig70567650",name:"PEPPRIG éponge à récurer, rouge foncé",brand:"IKEA",category:"kitchen",qty:2,dims:{w:9.84,d:12.01,h:1.82},glbPath:"items/pepprig70567650/Pepprig70567650.glb",photos:["items/pepprig70567650/Pepprig70567650.jpg","items/pepprig70567650/Pepprig70567650_1.jpg","items/pepprig70567650/Pepprig70567650_2.jpg","items/pepprig70567650/Pepprig70567650_3.jpg","items/pepprig70567650/Pepprig70567650_4.jpg","items/pepprig70567650/Pepprig70567650_5.jpg","items/pepprig70567650/Pepprig70567650_6.jpg"],url:"https://www.ikea.com/fr/fr/p/pepprig-eponge-a-recurer-vert-bleu-jaune-70567650/",price:"",notes:""},
  { id: 'lagerpoppel00561816', name: "LAGERPOPPEL housse de coussin, fuchsia, 40x58 cm", brand: 'IKEA', category: 'decor', qty: 2, dims: { w: 58, d: 40, h: 10 }, glbPath: 'items/lagerpoppel00561816/Lagerpoppel00561816.glb', photos: ['items/lagerpoppel00561816/Lagerpoppel00561816.jpg', 'items/lagerpoppel00561816/Lagerpoppel00561816_1.jpg', 'items/lagerpoppel00561816/Lagerpoppel00561816_2.jpg', 'items/lagerpoppel00561816/Lagerpoppel00561816_3.jpg'], url: 'https://www.ikea.com/fr/fr/p/lagerpoppel-housse-de-coussin-fuchsia-00561816/', price: '3,99', notes: '2 coussins accrochés en V par un coin sur mur EST tout en haut' },
  { id: 'bollsidan30574370', name: "BOLLSIDAN Table pour ordinateur portable, blanc, 68x36 cm", brand: 'IKEA', category: 'furniture', qty: 2, dims: { w: 68, d: 36, h: 70 }, glbPath: 'items/bollsidan30574370/Bollsidan30574370.glb', photos: ['items/bollsidan30574370/Bollsidan30574370.jpg', 'items/bollsidan30574370/Bollsidan30574370_1.jpg', 'items/bollsidan30574370/Bollsidan30574370_2.jpg', 'items/bollsidan30574370/Bollsidan30574370_3.jpg', 'items/bollsidan30574370/Bollsidan30574370_4.jpg', 'items/bollsidan30574370/Bollsidan30574370_5.jpg', 'items/bollsidan30574370/Bollsidan30574370_6.jpg'], url: 'https://www.ikea.com/fr/fr/p/bollsidan-table-pour-ordinateur-portable-blanc-30574370/', price: '39,99', notes: 'Surface 68×36cm ; bureau 1 : assis/debout avec Stackstod ; bureau 2 : laptop + téléphone + mug' },
  { id: 'stackstod60620144', name: "STACKSTOD organiseur bureau, rouge, 32x18x16 cm", brand: 'IKEA', category: 'storage', qty: 3, dims: { w: 32, d: 18, h: 16 }, glbPath: 'items/stackstod60620144/Stackstod60620144.glb', photos: ['items/stackstod60620144/Stackstod60620144.jpg', 'items/stackstod60620144/Stackstod60620144_1.jpg', 'items/stackstod60620144/Stackstod60620144_2.jpg', 'items/stackstod60620144/Stackstod60620144_3.jpg', 'items/stackstod60620144/Stackstod60620144_4.jpg'], url: 'https://www.ikea.com/fr/fr/p/stackstod-organiseur-bureau-rouge-60620144/', price: '2,99', notes: '1 sur Bureau 1, 2 dans les boîtes Dröna SDB' },
  { id: 'tjena80395489',    name: "TJENA organiseur de bureau, noir (modifié 4 bacs)", brand: 'IKEA', category: 'storage', qty: 1, dims: { w: 25, d: 17.5, h: 17.2 }, glbPath: 'items/tjena80395489/Tjena80395489.glb', url: 'https://www.ikea.com/jo/en/p/tjena-desk-organiser-black-80395489/', notes: 'Config modifiée : bac plateau 25×17,5×2,8 cm + grande boîte 24,6×8,8×17 cm arrière + rangée avant [cube moyen 9 cm | grand cube 13 cm | cube moyen 9 cm]' },
  { id: 'koppla00314741', name: "KOPPLA Prise quadruple 2 ports USB, blanc, 3", brand: 'IKEA', category: 'furniture', qty: 1, dims: { w: 6, d: 30, h: 10 }, glbPath: 'items/koppla00314741/Koppla00314741.glb', photos: ['items/koppla00314741/Koppla00314741.jpg', 'items/koppla00314741/Koppla00314741_1.jpg', 'items/koppla00314741/Koppla00314741_2.jpg'], url: 'https://www.ikea.com/fr/fr/p/koppla-prise-quadruple-2-ports-usb-blanc-00314741/', price: '17,99', notes: '' },
  { id: 'grejig40329868', name: "GREJIG Étagère à chaussures, 58x27 cm", brand: 'IKEA', category: 'storage', qty: 3, dims: { w: 58, d: 27, h: 17 }, glbPath: 'items/grejig40329868/Grejig40329868.glb', photos: ['items/grejig40329868/Grejig40329868.jpg', 'items/grejig40329868/Grejig40329868_1.jpg', 'items/grejig40329868/Grejig40329868_2.jpg', 'items/grejig40329868/Grejig40329868_3.jpg', 'items/grejig40329868/Grejig40329868_4.jpg', 'items/grejig40329868/Grejig40329868_5.jpg'], url: 'https://www.ikea.com/fr/fr/p/grejig-etagere-a-chaussures-gris-40329868/', price: '3,99', notes: '2 entrée couloir + 1 placard SDB le long de la porte droite' },
  { id: 'fniss40295439', name: "FNISS poubelle, blanc, 10 l", brand: 'IKEA', category: 'storage', qty: 2, dims: { w: 28, d: 28, h: 28 }, glbPath: 'items/fniss40295439/Fniss40295439.glb', photos: ['items/fniss40295439/Fniss40295439.jpg', 'items/fniss40295439/Fniss40295439_1.jpg', 'items/fniss40295439/Fniss40295439_2.jpg', 'items/fniss40295439/Fniss40295439_3.jpg', 'items/fniss40295439/Fniss40295439_4.jpg', 'items/fniss40295439/Fniss40295439_5.jpg'], url: 'https://www.ikea.com/fr/fr/p/fniss-poubelle-blanc-40295439/', price: '1,99', notes: '1 couloir, 1 séjour' },
  { id: 'lack90282180', name: "LACK étagère murale, blanc, 110x26 cm", brand: 'IKEA', category: 'storage', qty: 1, dims: { w: 110, d: 26, h: 5 }, glbPath: 'items/lack90282180/Lack90282180.glb', photos: ['items/lack90282180/Lack90282180.jpg', 'items/lack90282180/Lack90282180_1.jpg', 'items/lack90282180/Lack90282180_2.jpg', 'items/lack90282180/Lack90282180_3.jpg', 'items/lack90282180/Lack90282180_4.jpg', 'items/lack90282180/Lack90282180_5.jpg', 'items/lack90282180/Lack90282180_6.jpg'], url: 'https://www.ikea.com/fr/fr/p/lack-etagere-murale-blanc-90282180/', price: '14,99', notes: 'Murale, mur A séjour' },
  { id: 'variera60136623', name: "VARIERA demi-étagère, blanc, 32x28x16 cm", brand: 'IKEA', category: 'storage', qty: 1, dims: { w: 32, d: 28, h: 16 }, glbPath: 'items/variera60136623/Variera60136623.glb', photos: ['items/variera60136623/Variera60136623.jpg', 'items/variera60136623/Variera60136623_1.jpg', 'items/variera60136623/Variera60136623_2.jpg', 'items/variera60136623/Variera60136623_3.jpg', 'items/variera60136623/Variera60136623_4.jpg'], url: 'https://www.ikea.com/fr/fr/p/variera-demi-etagere-blanc-60136623/', price: '4,99', notes: 'Sur Kallax NE' },
  { id: 'variera80136622', name: "VARIERA demi-étagère, blanc, 32x13x16 cm", brand: 'IKEA', category: 'storage', qty: 1, dims: { w: 32, d: 13, h: 16 }, glbPath: 'items/variera80136622/Variera80136622.glb', photos: ['items/variera80136622/Variera80136622.jpg', 'items/variera80136622/Variera80136622_1.jpg', 'items/variera80136622/Variera80136622_2.jpg', 'items/variera80136622/Variera80136622_3.jpg'], url: 'https://www.ikea.com/fr/fr/p/variera-demi-etagere-blanc-80136622/', price: '3,99', notes: 'Sur Kallax NW' },
  { id: 'valloxen10415612', name: "VALLOXEN Abattant WC, blanc", brand: 'IKEA', category: 'bathroom', qty: 1, dims: { w: 36, d: 44, h: 4.4 }, photos: ['items/valloxen10415612/Valloxen10415612.jpg', 'items/valloxen10415612/Valloxen10415612_1.jpg', 'items/valloxen10415612/Valloxen10415612_2.jpg'], url: 'https://www.ikea.com/fr/fr/p/valloxen-abattant-wc-blanc-10415612/', price: '19,99', notes: 'Abattant WC avec amortisseurs intégrés' },
  { id: 'trixig80568084', name: "TRIXIG ensemble de mèches, lot de 20", brand: 'IKEA', category: 'tools', qty: 1, dims: { w: 10, d: 10, h: 10 }, glbPath: 'items/trixig80568084/Trixig80568084.glb', photos: ['items/trixig80568084/Trixig80568084.jpg', 'items/trixig80568084/Trixig80568084_1.jpg', 'items/trixig80568084/Trixig80568084_2.jpg', 'items/trixig80568084/Trixig80568084_3.jpg'], url: 'https://www.ikea.com/fr/fr/p/trixig-ensemble-de-meches-lot-de-20-80568084/', price: '4,99', notes: '' },
  { id: 'trixig50546908', name: "TRIXIG set de 175 vis et chevilles", brand: 'IKEA', category: 'tools', qty: 1, dims: { w: 10, d: 10, h: 10 }, glbPath: 'items/trixig50546908/Trixig50546908.glb', photos: ['items/trixig50546908/Trixig50546908.jpg', 'items/trixig50546908/Trixig50546908_1.jpg', 'items/trixig50546908/Trixig50546908_2.jpg', 'items/trixig50546908/Trixig50546908_3.jpg', 'items/trixig50546908/Trixig50546908_4.jpg', 'items/trixig50546908/Trixig50546908_5.jpg'], url: 'https://www.ikea.com/fr/fr/p/trixig-set-de-175-vis-et-chevilles-50546908/', price: '6,99', notes: '' },
  { id: 'trixig10546910', name: "TRIXIG visseuse/perceuse, li", brand: 'IKEA', category: 'tools', qty: 1, dims: { w: 6.8, d: 18.8, h: 24 }, glbPath: 'items/trixig10546910/Trixig10546910.glb', photos: ['items/trixig10546910/Trixig10546910.jpg', 'items/trixig10546910/Trixig10546910_1.jpg', 'items/trixig10546910/Trixig10546910_2.jpg', 'items/trixig10546910/Trixig10546910_3.jpg', 'items/trixig10546910/Trixig10546910_4.jpg', 'items/trixig10546910/Trixig10546910_5.jpg', 'items/trixig10546910/Trixig10546910_6.jpg'], url: 'https://www.ikea.com/fr/fr/p/trixig-visseuse-perceuse-li-ion-10546910/', price: '34,99', notes: '' },
  { id: 'samla70102972', name: "SAMLA boîte, transparent, 28x19x14 cm/5 l", brand: 'IKEA', category: 'storage', qty: 1, dims: { w: 28, d: 19, h: 14 }, glbPath: 'items/samla70102972/Samla70102972.glb', photos: ['items/samla70102972/Samla70102972.jpg', 'items/samla70102972/Samla70102972_1.jpg', 'items/samla70102972/Samla70102972_2.jpg', 'items/samla70102972/Samla70102972_3.jpg', 'items/samla70102972/Samla70102972_4.jpg', 'items/samla70102972/Samla70102972_5.jpg', 'items/samla70102972/Samla70102972_6.jpg'], url: 'https://www.ikea.com/fr/fr/p/samla-boite-transparent-70102972/', price: '1,49', notes: '' },
  { id: 'samla50455088', name: "SAMLA couvercle pour boîte 5L, transparent", brand: 'IKEA', category: 'storage', qty: 1, dims: { w: 20, d: 28, h: 1 }, glbPath: 'items/samla50455088/Samla50455088.glb', photos: ['items/samla50455088/Samla50455088.jpg', 'items/samla50455088/Samla50455088_1.jpg', 'items/samla50455088/Samla50455088_2.jpg', 'items/samla50455088/Samla50455088_3.jpg'], url: 'https://www.ikea.com/fr/fr/p/samla-couvercle-pour-boite-5l-transparent-50455088/', price: '0,50', notes: '' },
  { id: 'samla90455086', name: "SAMLA couvercle pour boîte 11/22 L, transparent", brand: 'IKEA', category: 'storage', qty: 1, dims: { w: 28, d: 39, h: 1 }, glbPath: 'items/samla90455086/Samla90455086.glb', photos: ['items/samla90455086/Samla90455086.jpg', 'items/samla90455086/Samla90455086_1.jpg', 'items/samla90455086/Samla90455086_2.jpg', 'items/samla90455086/Samla90455086_3.jpg'], url: 'https://www.ikea.com/fr/fr/p/samla-couvercle-pour-boite-11-22-l-transparent-90455086/', price: '2', notes: '' },
  { id: 'samla80102976', name: "SAMLA boîte, transparent, 39x28x28 cm/22 l", brand: 'IKEA', category: 'storage', qty: 1, dims: { w: 39, d: 28, h: 28 }, glbPath: 'items/samla80102976/Samla80102976.glb', photos: ['items/samla80102976/Samla80102976.jpg', 'items/samla80102976/Samla80102976_1.jpg', 'items/samla80102976/Samla80102976_2.jpg', 'items/samla80102976/Samla80102976_3.jpg', 'items/samla80102976/Samla80102976_4.jpg', 'items/samla80102976/Samla80102976_5.jpg', 'items/samla80102976/Samla80102976_6.jpg', 'items/samla80102976/Samla80102976_7.jpg'], url: 'https://www.ikea.com/fr/fr/p/samla-boite-transparent-80102976/', price: '3,99', notes: '' },
  { id: 'samla69440836', name: "SAMLA boîte avec couvercle, transparent, 39x28x14 cm/11 l", brand: 'IKEA', category: 'storage', qty: 1, dims: { w: 39, d: 28, h: 14 }, glbPath: 'items/samla69440836/Samla69440836.glb', photos: ['items/samla69440836/Samla69440836.jpg', 'items/samla69440836/Samla69440836_1.jpg', 'items/samla69440836/Samla69440836_2.jpg', 'items/samla69440836/Samla69440836_3.jpg', 'items/samla69440836/Samla69440836_4.jpg', 'items/samla69440836/Samla69440836_5.jpg', 'items/samla69440836/Samla69440836_6.jpg', 'items/samla69440836/Samla69440836_7.jpg'], url: 'https://www.ikea.com/fr/fr/p/samla-boite-avec-couvercle-transparent-s69440836/', price: '4,99', notes: '' },
  { id: 'dimpa10056770', name: "DIMPA sac de rangement, transparent, 65x22x65 cm", brand: 'IKEA', category: 'storage', qty: 2, dims: { w: 65, d: 22, h: 65 }, glbPath: 'items/dimpa10056770/Dimpa10056770.glb', photos: ['items/dimpa10056770/Dimpa10056770.jpg', 'items/dimpa10056770/Dimpa10056770_1.jpg', 'items/dimpa10056770/Dimpa10056770_2.jpg', 'items/dimpa10056770/Dimpa10056770_3.jpg', 'items/dimpa10056770/Dimpa10056770_4.jpg', 'items/dimpa10056770/Dimpa10056770_5.jpg', 'items/dimpa10056770/Dimpa10056770_6.jpg', 'items/dimpa10056770/Dimpa10056770_3d_preview.png'], url: 'https://www.ikea.com/fr/fr/p/dimpa-sac-de-rangement-transparent-10056770/', price: '3,50', notes: '2 sacs de rangement le long du mur Ouest au sol' },
  { id: 'mulig30179435', name: "MULIG Tringle à vêtements, blanc", brand: 'IKEA', category: 'storage', qty: 1, dims: { w: 60, d: 26, h: 16 }, glbPath: 'items/mulig30179435/Mulig30179435.glb', photos: ['items/mulig30179435/Mulig30179435.jpg', 'items/mulig30179435/Mulig30179435_1.jpg', 'items/mulig30179435/Mulig30179435_2.jpg', 'items/mulig30179435/Mulig30179435_3.jpg', 'items/mulig30179435/Mulig30179435_4.jpg'], url: 'https://www.ikea.com/fr/fr/p/mulig-tringle-a-vetements-blanc-30179435/', price: '4,99', notes: 'Penderie mur A séjour avec 6 cintres Spruttig' },
  { id: 'spruttig20317079', name: "SPRUTTIG cintre, noir", brand: 'IKEA', category: 'storage', qty: 18, dims: { w: 39, d: 0.4, h: 19 }, glbPath: 'items/spruttig20317079/Spruttig20317079.glb', photos: ['items/spruttig20317079/Spruttig20317079.jpg', 'items/spruttig20317079/Spruttig20317079_1.jpg', 'items/spruttig20317079/Spruttig20317079_2.jpg', 'items/spruttig20317079/Spruttig20317079_3.jpg', 'items/spruttig20317079/Spruttig20317079_4.jpg', 'items/spruttig20317079/Spruttig20317079_5.jpg', 'items/spruttig20317079/Spruttig20317079_6.jpg'], url: 'https://www.ikea.com/fr/fr/p/spruttig-cintre-noir-20317079/', price: '3,50', notes: '18 cintres au total (6 par portant Mackapär et 6 sur tringle Mulig)' },
  { id: 'mackapar50530988', name: "MACKAPÄR rangement ouvert vêtements+chaussur, blanc, 78x32x200 cm", brand: 'IKEA', category: 'furniture', qty: 1, dims: { w: 78, d: 32, h: 200 }, glbPath: 'items/mackapar50530988/Mackapar50530988.glb', photos: ['items/mackapar50530988/Mackapar50530988.jpg', 'items/mackapar50530988/Mackapar50530988_1.jpg', 'items/mackapar50530988/Mackapar50530988_2.jpg', 'items/mackapar50530988/Mackapar50530988_3.jpg', 'items/mackapar50530988/Mackapar50530988_4.jpg', 'items/mackapar50530988/Mackapar50530988_5.jpg', 'items/mackapar50530988/Mackapar50530988_6.jpg', 'items/mackapar50530988/Mackapar50530988_7.jpg', 'items/mackapar50530988/Mackapar50530988_8.jpg'], url: 'https://www.ikea.com/fr/fr/p/mackapaer-rangement-ouvert-vetements-chaussur-blanc-50530988/', price: '89,99', notes: '' },
  { id: 'vatterso20562909', name: "VÄTTERSÖ boîte de rangement, extérieur, gris foncé, 156x72x79 cm", brand: 'IKEA', category: 'furniture', qty: 1, dims: { w: 156, d: 72, h: 79 }, glbPath: 'items/vatterso20562909/Vatterso20562909.glb', photos: ['items/vatterso20562909/Vatterso20562909.jpg', 'items/vatterso20562909/Vatterso20562909_1.jpg', 'items/vatterso20562909/Vatterso20562909_2.jpg', 'items/vatterso20562909/Vatterso20562909_3.jpg', 'items/vatterso20562909/Vatterso20562909_4.jpg', 'items/vatterso20562909/Vatterso20562909_5.jpg'], url: 'https://www.ikea.com/fr/fr/p/vaettersoe-boite-de-rangement-exterieur-gris-fonce-20562909/', price: '159', notes: '' },
  { id: 'lillhavet80461276', name: "LILLHAVET égouttoir multifonction, anthracite", brand: 'IKEA', category: 'furniture', qty: 1, dims: { w: 17.4, d: 47.8, h: 14 }, glbPath: 'items/lillhavet80461276/Lillhavet80461276.glb', photos: ['items/lillhavet80461276/Lillhavet80461276.jpg', 'items/lillhavet80461276/Lillhavet80461276_1.jpg', 'items/lillhavet80461276/Lillhavet80461276_2.jpg', 'items/lillhavet80461276/Lillhavet80461276_3.jpg', 'items/lillhavet80461276/Lillhavet80461276_4.jpg', 'items/lillhavet80461276/Lillhavet80461276_3d_preview.png'], url: 'https://www.ikea.com/fr/fr/p/lillhavet-egouttoir-multifonction-anthracite-80461276/', price: '16,99', notes: '' },
  { id: 'fornuft80428475', name: "FÖRNUFT petite cuillère, acier inoxydable, 14 cm", brand: 'IKEA', category: 'kitchen', qty: 1, dims: { w: 10, d: 14, h: 10 }, glbPath: 'items/fornuft80428475/Fornuft80428475.glb', photos: ['items/fornuft80428475/Fornuft80428475.jpg', 'items/fornuft80428475/Fornuft80428475_1.jpg', 'items/fornuft80428475/Fornuft80428475_2.jpg', 'items/fornuft80428475/Fornuft80428475_3d_preview.png'], url: 'https://www.ikea.com/fr/fr/p/foernuft-petite-cuillere-acier-inoxydable-80428475/', price: '2,49', notes: '' },
  { id: 'fornuft90428489', name: "FÖRNUFT cuillère, acier inoxydable, 19 cm", brand: 'IKEA', category: 'kitchen', qty: 1, dims: { w: 10, d: 19, h: 10 }, glbPath: 'items/fornuft90428489/Fornuft90428489.glb', photos: ['items/fornuft90428489/Fornuft90428489.jpg', 'items/fornuft90428489/Fornuft90428489_1.jpg', 'items/fornuft90428489/Fornuft90428489_2.jpg', 'items/fornuft90428489/Fornuft90428489_3d_preview.png'], url: 'https://www.ikea.com/fr/fr/p/foernuft-cuillere-acier-inoxydable-90428489/', price: '2,49', notes: '' },
  { id: 'fornuft10428488', name: "FÖRNUFT couteau, acier inoxydable, 21 cm", brand: 'IKEA', category: 'kitchen', qty: 1, dims: { w: 10, d: 21, h: 10 }, glbPath: 'items/fornuft10428488/Fornuft10428488.glb', photos: ['items/fornuft10428488/Fornuft10428488.jpg', 'items/fornuft10428488/Fornuft10428488_1.jpg', 'items/fornuft10428488/Fornuft10428488_2.jpg', 'items/fornuft10428488/Fornuft10428488_3d_preview.png'], url: 'https://www.ikea.com/fr/fr/p/foernuft-couteau-acier-inoxydable-10428488/', price: '2,49', notes: '' },
  { id: 'fornuft40428482', name: "FÖRNUFT fourchette, acier inoxydable, 19 cm", brand: 'IKEA', category: 'kitchen', qty: 1, dims: { w: 10, d: 19, h: 10 }, glbPath: 'items/fornuft40428482/Fornuft40428482.glb', photos: ['items/fornuft40428482/Fornuft40428482.jpg', 'items/fornuft40428482/Fornuft40428482_1.jpg', 'items/fornuft40428482/Fornuft40428482_2.jpg', 'items/fornuft40428482/Fornuft40428482_3d_preview.png'], url: 'https://www.ikea.com/fr/fr/p/foernuft-fourchette-acier-inoxydable-40428482/', price: '2,49', notes: '' },
  { id: 'snitta00287295', name: "SNITTA couteau, noir, 22 cm", brand: 'IKEA', category: 'kitchen', qty: 1, dims: { w: 10, d: 22, h: 10 }, glbPath: 'items/snitta00287295/Snitta00287295.glb', photos: ['items/snitta00287295/Snitta00287295.jpg', 'items/snitta00287295/Snitta00287295_1.jpg', 'items/snitta00287295/Snitta00287295_2.jpg', 'items/snitta00287295/Snitta00287295_3d_preview.png'], url: 'https://www.ikea.com/fr/fr/p/snitta-couteau-noir-00287295/', price: '4,99', notes: '' },
  { id: 'famnig27470460', name: "FAMNIG HJÄRTA coussin, rouge, 40x101 cm", brand: 'IKEA', category: 'decor', qty: 1, dims: { w: 101, d: 40, h: 10 }, glbPath: 'items/famnig27470460/Famnig27470460.glb', photos: ['items/famnig27470460/Famnig27470460.jpg', 'items/famnig27470460/Famnig27470460_1.jpg', 'items/famnig27470460/Famnig27470460_2.jpg', 'items/famnig27470460/Famnig27470460_3.jpg', 'items/famnig27470460/Famnig27470460_3d_preview.png'], url: 'https://www.ikea.com/fr/fr/p/famnig-hjaerta-coussin-rouge-27470460/', price: '14,99', notes: 'Utilisé comme parachute pour le déploiement des personnages' },
  { id: 'blaskata50569513', name: "BLÅSKATA coussin, cylindrique/gris clair, 80 cm", brand: 'IKEA', category: 'decor', qty: 1, dims: { w: 20, d: 100, h: 20 }, glbPath: 'items/blaskata50569513/Blaskata50569513.glb', photos: ['items/blaskata50569513/Blaskata50569513.jpg', 'items/blaskata50569513/Blaskata50569513_1.jpg', 'items/blaskata50569513/Blaskata50569513_2.jpg', 'items/blaskata50569513/Blaskata50569513_3.jpg', 'items/blaskata50569513/Blaskata50569513_4.jpg', 'items/blaskata50569513/Blaskata50569513_5.jpg', 'items/blaskata50569513/Blaskata50569513_6.jpg', 'items/blaskata50569513/Blaskata50569513_7.jpg', 'items/blaskata50569513/Blaskata50569513_8.jpg', 'items/blaskata50569513/Blaskata50569513_3d_preview.png'], url: 'https://www.ikea.com/fr/fr/p/blaskata-coussin-cylindrique-gris-clair-50569513/', price: '24,99', notes: 'IKEA utilisé comme objet générique pour les traversins' },
  { id: 'altappen90420898', name: "ALTAPPEN Caillebotis, gris clair", brand: 'IKEA', category: 'decor', qty: 1, dims: { w: 30, d: 30, h: 0.6 }, glbPath: 'items/altappen90420898/Altappen90420898.glb', photos: ['items/altappen90420898/Altappen90420898.jpg', 'items/altappen90420898/Altappen90420898_1.jpg', 'items/altappen90420898/Altappen90420898_2.jpg', 'items/altappen90420898/Altappen90420898_3.jpg', 'items/altappen90420898/Altappen90420898_4.jpg', 'items/altappen90420898/Altappen90420898_5.jpg', 'items/altappen90420898/Altappen90420898_6.jpg', 'items/altappen90420898/Altappen90420898_3d_preview.png'], url: 'https://www.ikea.com/fr/fr/p/altappen-caillebotis-gris-clair-90420898/', price: '9,99', notes: 'Jardin, dalles assemblées' },
  { id: 'anneland60481727', name: "ÅNNELAND matelas hybride, mi-ferme/blanc, 80x200 cm", brand: 'IKEA', category: 'furniture', qty: 1, dims: { w: 80, d: 200, h: 24 }, glbPath: 'items/anneland70481722/Anneland70481722.glb', photos: ['items/anneland70481722/Anneland70481722.jpg', 'items/anneland70481722/Anneland70481722_1.jpg', 'items/anneland70481722/Anneland70481722_2.jpg', 'items/anneland70481722/Anneland70481722_3.jpg', 'items/anneland70481722/Anneland70481722_4.jpg', 'items/anneland70481722/Anneland70481722_5.jpg', 'items/anneland70481722/Anneland70481722_6.jpg', 'items/anneland70481722/Anneland70481722_7.jpg', 'items/anneland70481722/Anneland70481722_8.jpg', 'items/anneland70481722/Anneland70481722_9.jpg', 'items/anneland70481722/Anneland70481722_10.jpg', 'items/anneland70481722/Anneland70481722_11.jpg', 'items/anneland70481722/Anneland70481722_12.jpg', 'items/anneland70481722/Anneland70481722_13.jpg', 'items/anneland70481722/Anneland70481722_3d_preview.png'], url: 'https://www.ikea.com/fr/fr/p/anneland-matelas-hybride-mi-ferme-blanc-60481727/', price: '349', notes: "Lit principal/haut/Ouest. Les lits peuvent s'empiler mais sont en mode canapé/séparé par défaut pour faire un lit et un canapé/plan de travail." },
  { id: 'vestmarka90470195', name: "VESTMARKA matelas à ressorts, ferme/bleu clair, 80x200 cm", brand: 'IKEA', category: 'furniture', qty: 1, dims: { w: 80, d: 200, h: 18 }, glbPath: 'items/vestmarka90470195/Vestmarka90470195.glb', photos: ['items/vestmarka90470195/Vestmarka90470195.jpg', 'items/vestmarka90470195/Vestmarka90470195_1.jpg', 'items/vestmarka90470195/Vestmarka90470195_2.jpg', 'items/vestmarka90470195/Vestmarka90470195_3.jpg', 'items/vestmarka90470195/Vestmarka90470195_4.jpg', 'items/vestmarka90470195/Vestmarka90470195_5.jpg', 'items/vestmarka90470195/Vestmarka90470195_6.jpg', 'items/vestmarka90470195/Vestmarka90470195_7.jpg', 'items/vestmarka90470195/Vestmarka90470195_8.jpg', 'items/vestmarka90470195/Vestmarka90470195_3d_preview.png'], url: 'https://www.ikea.com/fr/fr/p/vestmarka-matelas-a-ressorts-ferme-bleu-clair-90470195/', price: '99', notes: "Lit secondaire/bas/Est/Amour. Les lits peuvent s'empiler mais sont en mode canapé/séparé par défaut." },
  { id: 'nasfjallet10558045', name: "NÄSFJÄLLET surmatelas, blanc, 80x200 cm", brand: 'IKEA', category: 'furniture', qty: 1, dims: { w: 80, d: 200, h: 4 }, glbPath: 'items/nasfjallet10558045/Nasfjallet10558045.glb', photos: ['items/nasfjallet10558045/Nasfjallet10558045.jpg', 'items/nasfjallet10558045/Nasfjallet10558045_1.jpg', 'items/nasfjallet10558045/Nasfjallet10558045_2.jpg', 'items/nasfjallet10558045/Nasfjallet10558045_3.jpg', 'items/nasfjallet10558045/Nasfjallet10558045_4.jpg', 'items/nasfjallet10558045/Nasfjallet10558045_5.jpg', 'items/nasfjallet10558045/Nasfjallet10558045_6.jpg', 'items/nasfjallet10558045/Nasfjallet10558045_7.jpg', 'items/nasfjallet10558045/Nasfjallet10558045_3d_preview.png'], url: 'https://www.ikea.com/fr/fr/p/naesfjaellet-surmatelas-blanc-10558045/', price: '35', notes: 'Sur-matelas pour lit principal (haut/Ouest).' },
  {
    id: 'reolink-fe-w',
    name: 'Reolink Caméra Fisheye FE-W 6MP 360°',
    brand: 'Reolink',
    category: 'tech',
    qty: 1,
    dims: { w: 12.6, d: 12.6, h: 4.92 },
    notes: 'Caméra de surveillance Fisheye 360° Wi-Fi 2.4/5GHz 2K+ 6MP, vision nocturne, plafond',
    glbPath: 'items/reolink-fe-w/reolink-fe-w.glb',
    url: 'https://www.amazon.fr/Reolink-Int%C3%A9rieure-Correction-Distorsion-Bidirectionne/dp/B0CDZS7TX9',
    photos: [
      'items/reolink-fe-w/reolink-fe-w-1.jpg',
      'items/reolink-fe-w/reolink-fe-w-2.jpg',
      'items/reolink-fe-w/reolink-fe-w-3.jpg',
      'items/reolink-fe-w/reolink-fe-w-4.jpg',
      'items/reolink-fe-w/reolink-fe-w_3d_preview.png',
    ],
  },

  // ── STORAGE ──────────────────────────────────────────────────────────────────
  { id: 'kallax-2x1',       name: 'KALLAX étagère, blanc, 77x41 cm',brand: 'IKEA',     category: 'storage',   qty: 5,  dims: { w: 76.5, d: 39, h: 41 }, notes: 'NE (1), SE (2 pivotées), NW (1 pivotée), cuisine (1)', glbPath: 'items/kallax90301555/Kallax90301555.glb', photos: ['items/kallax90301555/Kallax90301555.jpg', 'items/kallax90301555/Kallax90301555_1.jpg', 'items/kallax90301555/Kallax90301555_2.jpg', 'items/kallax90301555/Kallax90301555_3.jpg'], url: 'https://www.ikea.com/fr/fr/p/kallax-etagere-blanc-90301555/', price: '29,99' },
  { id: 'kallax-2x2',       name: 'KALLAX Étagère, blanc, 77x77 cm',brand: 'IKEA',     category: 'storage',   qty: 3,  dims: { w: 76.5, d: 39, h: 76.5 }, notes: 'NE (1), cuisine (2)',                                 glbPath: 'items/kallax20275814/Kallax20275814.glb', photos: ['items/kallax20275814/Kallax20275814.jpg', 'items/kallax20275814/Kallax20275814_1.jpg', 'items/kallax20275814/Kallax20275814_2.jpg', 'items/kallax20275814/Kallax20275814_3.jpg'], url: 'https://www.ikea.com/fr/fr/p/kallax-etagere-blanc-20275814/', price: '34,99' },
  { id: 'kallax-1x1',       name: 'KALLAX Étagère, blanc, 42x42 cm',brand: 'IKEA',     category: 'storage',   qty: 2,  dims: { w: 41.5, d: 39, h: 40.7 }, notes: 'NW milieu + haut (pivotées)',                         glbPath: 'items/kallax20301554/Kallax20301554.glb', photos: ['items/kallax20301554/Kallax20301554.jpg', 'items/kallax20301554/Kallax20301554_1.jpg', 'items/kallax20301554/Kallax20301554_2.jpg'], url: 'https://www.ikea.com/fr/fr/p/kallax-etagere-blanc-20301554/', price: '24,99' },
  { id: 'meuble-t',          name: 'Bibliothèque (MeubleT)',         brand: '',         category: 'storage',   qty: 1,  dims: { w: 80,   d: 27.5, h: 55   }, notes: 'Meuble bibliothèque en T avec étagère excentrée (39,5 cm gauche, 18 cm droite), mur ouest', glbPath: 'items/meuble-t/meuble-t.glb' },
  { id: 'drona',             name: 'Boîte DRONA rouge',             brand: 'IKEA',     category: 'storage',   qty: 29, dims: { w: 33,   d: 38,   h: 33   }, notes: 'Dans les Kallax NE/SE/NW/cuisine, Mackapär, meubles SDB et cuisine', glbPath: 'items/dröna/DronaRed.glb', photos: ['items/drona40249353/drona-1.jpg', 'items/drona40249353/drona-2.jpg', 'items/drona40249353/drona-3.jpg', 'items/drona40249353/drona-4.jpg', 'items/drona40249353/drona-5.jpg'], price: '4,99', url: 'https://www.ikea.com/be/fr/p/droena-rangement-tissu-rouge-40249353/' },

  { id: 'utaker-stack',     name: 'UTÅKER Lit empilable, pin, 80x200 cm', brand: 'IKEA', category: 'furniture', qty: 1, dims: { w: 205, d: 83, h: 46 }, notes: 'Paire de lits empilables. Configuration en mode lit simple (séparés) ou lit double (contre le mur ouest ou le mur est).', url: 'https://www.ikea.com/fr/fr/p/utaker-lit-empilable-pin-00360484/', price: '199', photos: ['items/utaker-stack/utaker-stack-1.jpg', 'items/utaker-stack/utaker-stack-2.jpg', 'items/utaker-stack/utaker-stack-3.jpg'] },
  { id: 'utaker-lower',     name: 'UTÅKER Lit empilable, pin, 80x200 cm (bas)', brand: 'IKEA', category: 'furniture', qty: 1, dims: { w: 205, d: 83, h: 23 }, notes: 'Lit secondaire/bas/Est/Amour. Matelas VESTMARKA 200x80cm.', glbPath: 'items/utaker00360484/Utaker00360484-1.glb', url: 'https://www.ikea.com/fr/fr/p/utaker-lit-empilable-pin-00360484/', price: '199', photos: ['items/utaker-lower/utaker-lower-1.jpg', 'items/utaker-lower/utaker-lower-2.jpg', 'items/utaker-lower/utaker-lower-3.jpg'] },
  { id: 'utaker-upper',     name: 'UTÅKER Lit empilable, pin, 80x200 cm (haut)', brand: 'IKEA', category: 'furniture', qty: 1, dims: { w: 205, d: 83, h: 23 }, notes: 'Lit principal/haut/Ouest. Matelas ÅNNELAND 200x80cm + sur-matelas.', glbPath: 'items/utaker00360484/Utaker00360484-2.glb', url: 'https://www.ikea.com/fr/fr/p/utaker-lit-empilable-pin-00360484/', price: '199', photos: ['items/utaker-upper/utaker-upper-1.jpg', 'items/utaker-upper/utaker-upper-2.jpg', 'items/utaker-upper/utaker-upper-3.jpg'] },
  { id: 'smorkull-chair',   name: 'SMÖRKULL chaise de bureau av accoudoirs, Gräsnäs rouge', brand: 'IKEA', category: 'furniture', qty: 1, dims: { w: 65, d: 66, h: 108 }, notes: '', glbPath: 'items/smorkull60503437/Smorkull60503437.glb', url: 'https://www.ikea.com/fr/fr/p/smoerkull-chaise-de-bureau-av-accoudoirs-graesnaes-rouge-60503437/', price: '149', photos: ['items/smorkull60503437/Smorkull60503437.jpg', 'items/smorkull60503437/Smorkull60503437_1.jpg', 'items/smorkull60503437/Smorkull60503437_2.jpg', 'items/smorkull60503437/Smorkull60503437_3.jpg', 'items/smorkull60503437/Smorkull60503437_4.jpg', 'items/smorkull60503437/Smorkull60503437_5.jpg', 'items/smorkull60503437/Smorkull60503437_6.jpg', 'items/smorkull60503437/Smorkull60503437_7.jpg', 'items/smorkull60503437/Smorkull60503437_8.jpg', 'items/smorkull60503437/Smorkull60503437_9.jpg', 'items/smorkull60503437/Smorkull60503437_10.jpg', 'items/smorkull60503437/Smorkull60503437_11.jpg'] },
  { id: 'raskog-large',     name: 'RÅSKOG desserte, blanc, 35x45x77 cm', brand: 'IKEA', category: 'storage', qty: 1, dims: { w: 35, d: 45, h: 77 }, notes: 'Roulante, têtes de mannequin dessus', glbPath: 'items/raskog30586783/Raskog30586783.glb', url: 'https://www.ikea.com/fr/fr/p/raskog-desserte-blanc-30586783/', price: '29,99', photos: ['items/raskog30586783/Raskog30586783.jpg', 'items/raskog30586783/Raskog30586783_1.jpg', 'items/raskog30586783/Raskog30586783_2.jpg'] },
  {
    id: 'chest-bench', name: 'Coffre banc YITAHOME 100 Gal — FTPLDB-0004', brand: 'YITAHOME', category: 'furniture', qty: 1,
    dims: { w: 122, d: 55, h: 62 }, notes: 'Gris, jardin derrière canapé ouest. ASIN : B08TQMJJN4.',
    url: 'https://www.amazon.fr/dp/B08TQMJJN4',
    price: '132,97',
    description: 'Coffre banc extérieur en résine grise à finition imitation rotin tressé, référence YITAHOME FTPLDB-0004. Capacité de 100 gallons américains (environ 379 litres) pour ranger coussins, outils de jardin et accessoires de piscine. Coussin d’assise avec housse amovible zippée et tissu hydrofuge. Poignées latérales intégrées et couvercle assisté par vérins hydrauliques. Dimensions indiquées sur les visuels : 121,7 × 54,6 × 61,5 cm, hauteur avec coussin 64,3 cm. Prix communiqué par l’utilisateur : 132,97 €.',
    photos: [
      'items/chest-bench/chest-bench-1.png',
      'items/chest-bench/chest-bench-2.png',
      'items/chest-bench/chest-bench-3.png',
      'items/chest-bench/chest-bench-4.png',
      'items/chest-bench/chest-bench-5.png',
      'items/chest-bench/chest-bench-6.png',
      'items/chest-bench/chest-bench-7.png',
      'items/chest-bench/chest-bench-8.png',
      'items/chest-bench/chest-bench-9.png',
      'items/chest-bench/chest-bench-10.png',
    ],
  },
  { id: 'armrest-sofa', glbPath: 'items/armrest-sofa-gris/TectakeSintra.glb', name: 'Canapé de jardin (grand)',       brand: 'Tectake',  category: 'furniture', qty: 1, dims: { w: 157,  d: 61,   h: 89   }, notes: 'Tectake Sintra, modèle Blender d’après les photos : résine tressée grise, coussins anthracite avec passepoils, pieds inclinés et charnières. Accoudoirs gauche et droit indépendants, transformables en lit de jour de 183,5 cm. Dimensions fabricant ; détails reconstitués depuis les photos.', url: 'https://www.amazon.fr/gp/product/B0FFHJ2TVP', photos: ['items/armrest-sofa-gris/armrest-sofa-gris-1.jpg', 'items/armrest-sofa-gris/armrest-sofa-gris-2.jpg', 'items/armrest-sofa-gris/armrest-sofa-gris-3.jpg', 'items/armrest-sofa-gris/armrest-sofa-gris-4.jpg', 'items/armrest-sofa-gris/armrest-sofa-gris-5.jpg', 'items/armrest-sofa-gris/armrest-sofa-gris-6.jpg', 'items/armrest-sofa-gris/armrest-sofa-gris-7.jpg', 'items/armrest-sofa-gris/armrest-sofa-gris-8.jpg', 'items/armrest-sofa-gris/preview-three-quarter.png', 'items/armrest-sofa-gris/preview-front.png', 'items/armrest-sofa-gris/preview-back.png', 'items/armrest-sofa-gris/preview-flat.png', 'items/armrest-sofa-gris/preview-left-flat.png', 'items/armrest-sofa-gris/preview-right-flat.png'] },
  { id: 'armless-sofa',     name: 'Canapé de jardin (petit)',       brand: '',         category: 'furniture', qty: 1, dims: { w: 100,  d: 60,   h: 100  }, notes: 'Rouge, sans accoudoirs', glbPath: 'items/armless-sofa/armless-sofa.glb' },
  { id: 'vihals-chair',     name: 'VIHALS chaise pliante, rouge',    brand: 'IKEA',     category: 'furniture', qty: 1, dims: { w: 43, d: 47, h: 80 }, notes: 'Rouge, pliable. Action plier/déplier avec animation hinge.', glbPath: 'items/vihals70592744/Vihals70592744.glb', url: 'https://www.ikea.com/fr/fr/p/vihals-chaise-pliante-rouge-70592744/', price: '14,99', photos: ['items/vihals70592744/Vihals70592744.jpg', 'items/vihals70592744/Vihals70592744_1.jpg', 'items/vihals70592744/Vihals70592744_2.jpg', 'items/vihals70592744/Vihals70592744_3.jpg'] },

  // ── TECH ─────────────────────────────────────────────────────────────────────
  { id: 'tv',               name: 'Télévision CHiQ L32H7A',         brand: 'CHiQ',      category: 'tech',     qty: 1, dims: { w: 73,   d: 8,    h: 45   }, notes: '32" (80cm diag) — Android 9 Smart TV, HD, WiFi, BT, Google Assistant, Netflix, Prime Video, 2×HDMI, USB — Classe F — murale, orientée séjour', photos: ['items/chiq-l32h7a/chiq-l32h7a-1.jpg'] },
  { id: 'mini-pc',          name: 'Mini PC MLLSE G2 Pro',            brand: 'MLLSE',     category: 'tech',     qty: 1, dims: { w: 8.7,  d: 8.7,  h: 3.9  }, notes: 'Intel Twin Lake N150, LPDDR5 12 Go, 512 Go SSD, Wi-Fi 5, BT 5.0 — bleu nuit, bouton rouge', glbPath: 'items/mllse-g2-pro/mllse-g2-pro.glb', photos: ['items/mllse-g2-pro/mllse-g2-pro-1.jpg', 'items/mllse-g2-pro/mllse-g2-pro-2.jpg', 'items/mllse-g2-pro/mllse-g2-pro-3.jpg', 'items/mllse-g2-pro/mllse-g2-pro-4.jpg', 'items/mllse-g2-pro/mllse-g2-pro-5.jpg', 'items/mllse-g2-pro/mllse-g2-pro-6.jpg'] },
  { id: 'laptop',           name: 'Framework Laptop 13"',           brand: 'Framework', category: 'tech',     qty: 1, dims: { w: 29.7, d: 22.8, h: 1.55 }, notes: 'AMD Ryzen AI 5 340, 2256×1504 13", bureau 2', photos: ['items/framework-laptop13/framework-laptop13-1.jpg', 'items/framework-laptop13/framework-laptop13-2.jpg', 'items/framework-laptop13/framework-laptop13-3.jpg', 'items/framework-laptop13/framework-laptop13-4.jpg', 'items/framework-laptop13/framework-laptop13-5.jpg', 'items/framework-laptop13/framework-laptop13-6.jpg'] },
  { id: 'phone',            name: 'Téléphone OnePlus Nord 4',       brand: 'OnePlus',   category: 'tech',     qty: 1, dims: { w: 7.5,  d: 16.2, h: 0.8  }, notes: 'Coque rouge, bureau 2', photos: ['items/oneplus-nord4/oneplus-nord4-2.jpg', 'items/oneplus-nord4/oneplus-nord4-3.jpg', 'items/oneplus-nord4/oneplus-nord4-4.jpg', 'items/oneplus-nord4/oneplus-nord4-5.jpg'] },
  { id: 'scooter',          name: 'Trottinette Xiaomi 4',           brand: 'Xiaomi',    category: 'tech',     qty: 1, dims: { w: 56.5, d: 119.2, h: 127.1 }, notes: 'Guidon déplié, couloir — Acheté le 08/07/2025 — Darty', glbPath: 'items/xiaomi-scooter4/xiaomi-scooter4.glb', photos: ['items/xiaomi-scooter4/xiaomi-scooter4-1.jpg', 'items/xiaomi-scooter4/xiaomi-scooter4_3d_preview.png'] },
  { id: 'air-performer',    name: 'Air Performer AMF870/15',        brand: 'Philips',   category: 'tech',     qty: 1, dims: { w: 32.5, d: 32.5, h: 106.4 }, notes: 'Purificateur/ventilateur bladeless, 70 m², Wi-Fi', glbPath: 'items/philips-amf870/philips-amf870.glb', photos: ['items/philips-amf870/philips-amf870-1.avif', 'items/philips-amf870/philips-amf870-2.avif', 'items/philips-amf870/philips-amf870-3.avif', 'items/philips-amf870/philips-amf870-4.avif', 'items/philips-amf870/philips-amf870-5.avif', 'items/philips-amf870/philips-amf870-6.avif'] },
  { id: 'vacuum-cleaner',   name: 'Aspirateur balai X-Force Flex RH2079WO', brand: 'Rowenta', category: 'tech', qty: 1, dims: { w: 24.8, d: 23.4, h: 112 }, notes: 'Sans fil 18V, 100 AW, 30 min autonomie, rouge | Acheté le 14/02/2026 — garantie 2 ans (jusqu\'au 14/02/2028)', glbPath: 'items/rowenta-rh2079wo/rowenta-rh2079wo.glb', photos: ['items/rowenta-rh2079wo/rowenta-rh2079wo-1.jpg', 'items/rowenta-rh2079wo/rowenta-rh2079wo-2.jpg', 'items/rowenta-rh2079wo/rowenta-rh2079wo-3.jpg', 'items/rowenta-rh2079wo/rowenta-rh2079wo-4.jpg', 'items/rowenta-rh2079wo/rowenta-rh2079wo_3d_preview.png'] },
  { id: 'sony-srs-xb33',    name: 'Enceinte Sony SRS-XB33',         brand: 'Sony',      category: 'tech',     qty: 1, dims: { w: 24.6, d: 10.6, h: 9.7  }, notes: 'EXTRA BASS Bluetooth, IPX5, 24h autonomie, rouge Fusion — jardin/couloir', glbPath: 'items/jbl-charge3/jbl-charge3.glb', photos: ['items/sony-srs-xb33/sony-srs-xb33-1.jpg', 'items/sony-srs-xb33/sony-srs-xb33-2.jpg', 'items/sony-srs-xb33/sony-srs-xb33-3.jpg', 'items/sony-srs-xb33/sony-srs-xb33-4.jpg', 'items/sony-srs-xb33/sony-srs-xb33-5.jpg', 'items/jbl-charge3/jbl-charge3_3d_preview.png'] },
  { id: 'google-nest-mini', name: 'Google Nest Mini (2ᵉ gén.)',     brand: 'Google',    category: 'tech',     qty: 1, dims: { w: 9.8,  d: 9.8,  h: 4.2  }, notes: 'Enceinte connectée Wi-Fi — mur Ouest (A), bordure miroirs nord, à 1.05 m du sol', glbPath: 'items/google-nest/google-nest.glb', url: 'https://store.google.com/fr/product/google_nest_mini' },
  { id: 'matter-hub',       name: 'Hub Matter',                     brand: '',          category: 'tech',     qty: 1, dims: { w: 9,    d: 9,    h: 2.2  }, notes: 'Passerelle domotique Matter — 90×90×22 mm, blanc mat, RESET + USB Type-C + RJ45 LAN.', glbPath: 'items/matter-hub/matter-hub.glb', photos: ['items/matter-hub/matter-hub-1.png'] },
  { id: 'freebox-pop',      name: 'Freebox Pop (Serveur)',          brand: 'Free',      category: 'tech',     qty: 1, dims: { w: 16.1, d: 16.1, h: 4 },   notes: 'Serveur Freebox Pop Wi-Fi rond blanc', glbPath: 'items/freebox-pop/freebox-pop.glb', url: 'https://www.free.fr/freebox/freebox-pop/' },
  { id: 'electric-racket',  name: 'Tapette à mouche électrique',    brand: '',          category: 'tech',     qty: 1, dims: { w: 24,   d: 2,    h: 43   }, notes: 'Tapette anti-moustique/mouche électrique', glbPath: 'items/electric-racket/electric-racket.glb' },
  { id: 'linky',            name: 'Compteur Linky',                 brand: 'Enedis',    category: 'tech',     qty: 1, dims: { w: 12,   d: 7.1,  h: 20   }, notes: 'Compteur électrique communicant Linky G3 — boîtier blanc, façade vert anis, écran LCD, boutons +/−, DEL témoin, logo enedis. Monté sur gaine 25.5×6.5cm dans le couloir, mur est, à 6cm de la face couloir du mur sud séjour, bas à 170cm du sol.', glbPath: 'items/compteur-linky/compteur-linky.glb', photos: ['items/compteur-linky/compteur-linky_3d_preview.png'], url: 'https://www.enedis.fr/presse/avec-linky-la-sobriete-energetique-portee-de-main' },
  { id: 'laser-distancemaster', name: 'Télémètre laser DistanceMaster Compact 25m', brand: 'Laserliner', category: 'tech', qty: 1, dims: { w: 4.2, d: 2.5, h: 10 }, notes: 'Télémètre laser 25 m — Laserliner DistanceMaster Compact (réf 080.948A) — 100×42×25 mm, 63 g, ABS gris foncé/noir + bumpers caoutchouc nervurés, façade blanche, logo orange Laserliner, LCD multi-lignes (max/min/dernière), 4 boutons (DIST/MIN-MAX orange, mode aire/volume, mode mesure indirecte, C/OFF), précision ±3 mm, plage 0.2–25 m, 2× pile AAA — Leroy Merlin.', glbPath: 'items/distancemaster-compact/distancemaster-compact.glb', url: 'https://www.leroymerlin.fr/produits/telemetre-laser-25m-laserliner-distancemaster-compact-70189924.html', photos: ['items/distancemaster-compact/distancemaster-compact-1.png'] },
  {
    id: 'double-venus-pendant',
    name: 'Pendentif double symbole Vénus entrelacé (pendantif venus)',
    brand: 'Bijoux',
    category: 'decor',
    qty: 1,
    dims: { w: 3.0, d: 0.42, h: 4.0 },
    notes: 'Pendentif / pendantif double symbole féminin / Vénus / venus ♀ entrelacé en acier inoxydable poli miroir, 30×33 mm (hauteur totale 40 mm avec bélière, sans chaîne).',
    glbPath: 'items/double-venus-pendant/double-venus-pendant.glb',
    photos: [
      'items/double-venus-pendant/pendant-1.png',
      'items/double-venus-pendant/pendant-2.png',
      'items/double-venus-pendant/pendant-3.png',
      'items/double-venus-pendant/pendant-4.png'
    ],
    tags: ['pendentif', 'pendantif', 'venus', 'vénus', 'bijou', 'collier', 'symbole', 'femme', 'feminin', 'double-venus']
  },

  // ── KITCHEN ──────────────────────────────────────────────────────────────────
  { id: 'ikea36590066708', name: 'IKEA 365+ boîte avec couvercle, transparent/blanc, 2,3 l', brand: 'IKEA', category: 'kitchen', qty: 3, dims: { w: 17, d: 8, h: 30 }, glbPath: 'items/ikea36590066708/Ikea36590066708.glb', photos: ['items/ikea36590066708/Ikea36590066708.jpg', 'items/ikea36590066708/Ikea36590066708_1.jpg', 'items/ikea36590066708/Ikea36590066708_2.jpg', 'items/ikea36590066708/Ikea36590066708_3.jpg', 'items/ikea36590066708/Ikea36590066708_4.jpg', 'items/ikea36590066708/Ikea36590066708_5.jpg', 'items/ikea36590066708/Ikea36590066708_6.jpg', 'items/ikea36590066708/Ikea36590066708_7.jpg'], url: 'https://www.ikea.com/fr/fr/p/ikea-365-boite-avec-couvercle-transparent-blanc-90066708/', price: '3,99', notes: 'Trois boîtes côte à côte au bord avant de la case supérieure gauche (nord-ouest) du Kallax cuisine.' },
  { id: 'counter',          name: 'Plan de travail',                brand: '',         category: 'kitchen',   qty: 1, dims: { w: 100,  d: 60,   h: 3    }, notes: 'Blanc, avec trou évier', glbPath: 'items/counter/counter.glb' },
  { id: 'cabinet-wood',     name: 'METOD élément bas avec tablettes, blanc/Havstorp gris clair, 40x60 cm', brand: 'IKEA', category: 'storage', qty: 1, dims: { w: 40, d: 61.6, h: 88 }, notes: 'Blanc + porte gris brillant + poignée inox 213mm, meuble sous évier', glbPath: 'items/metod39537986/Metod39537986.glb', url: 'https://www.ikea.com/fr/fr/p/metod-element-bas-avec-tablettes-blanc-havstorp-gris-clair-s39537986/', price: '76', photos: ['items/metod39537986/Metod39537986.jpg', 'items/metod39537986/Metod39537986_2.jpg', 'items/metod39537986/Metod39537986_3.jpg', 'items/metod39537986/Metod39537986_4.jpg'] },
  { id: 'ringhult-door',    name: 'RINGHULT Porte, brillant gris clair, 40x80 cm', brand: 'IKEA', category: 'kitchen', qty: 1, dims: { w: 40, d: 1.7, h: 80 }, notes: 'Porte placard cuisine sous évier', glbPath: 'items/ringhult60327137/Ringhult60327137.glb', url: 'https://www.ikea.com/fr/fr/p/ringhult-porte-brillant-gris-clair-60327137/', price: '25', photos: ['items/ringhult60327137/Ringhult60327137.jpg', 'items/ringhult60327137/Ringhult60327137_1.jpg', 'items/ringhult60327137/Ringhult60327137_2.jpg', 'items/ringhult60327137/Ringhult60327137_3.jpg'] },
  { id: 'kallror',          name: 'KALLRÖR poignée, acier inoxydable, 213 mm', brand: 'IKEA', category: 'decor', qty: 3, dims: { w: 21.3, d: 3.8, h: 1.3 }, notes: 'Acier inoxydable, meubles cuisine + SDB (×3)', glbPath: 'items/kallror50357002/Kallror50357002.glb', url: 'https://www.ikea.com/fr/fr/p/kallroer-poignee-acier-inoxydable-50357002/', price: '10', photos: ['items/kallror50357002/Kallror50357002.jpg', 'items/kallror50357002/Kallror50357002_1.jpg', 'items/kallror50357002/Kallror50357002_2.jpg', 'items/kallror50357002/Kallror50357002_3.jpg'] },
  { id: 'fridge',           name: 'LAGAN Réfrigérateur 113 l',      brand: 'IKEA',     category: 'kitchen',   qty: 1, dims: { w: 60,   d: 63,   h: 172  }, notes: 'Blanc, comp. congélateur', glbPath: 'items/lagan réfrigérateur av comp congélateur indépendant-blanc 97-16 l/LAGAN Réfrigérateur av comp congélateur indépendant-blanc 97-16 l.glb', photos: ['items/fridge/fridge-1.jpg', 'items/fridge/fridge-2.jpg', 'items/fridge/fridge-3.jpg', 'items/lagan réfrigérateur av comp congélateur indépendant-blanc 97-16 l/LAGAN Réfrigérateur av comp congélateur indépendant-blanc 97-16 l_3d_preview.png'] },
  {
    id: 'ninja-sp101', name: 'Mini four Ninja Foodi 8-en-1 SP101EU', brand: 'Ninja', category: 'kitchen', qty: 1,
    dims: { w: 52.41, d: 37.69, h: 19.08 }, notes: 'Inox brossé, porte vitrée et rangement vertical.',
    glbPath: 'items/ninja-sp101/ninja-sp101-animated.glb',
    url: 'https://www.sharkninja.fr/mini-four-ninja-foodi-8-en-1-avec-air-fry-pizza-et-gratin-sp101eu/SP101EU.html',
    price: '229,99',
    description: 'Four de comptoir à huit modes : Air Fry, rôtissage, cuisson au four, grill, déshydratation, toast, bagel et maintien au chaud. Préchauffage annoncé en 60 secondes. La technologie Crisp Control associe six résistances infrarouges à une ventilation variable. Peut accueillir une pizza de 33 cm, 1 kg de frites ou six tranches de pain. Se relève pour libérer le plan de travail. Écran numérique, minuterie, lumière intérieure, ramasse-miettes amovible et accès arrière pour le nettoyage. Livré avec une plaque à pâtisserie, un panier Air Fry, une grille et un guide de recettes. Garantie limitée de deux ans. Prix relevé sur SharkNinja France le 23/10/2026 : 229,99 €, dont 1,25 € d’éco-participation.',
    photos: [
      'items/ninja-sp101/Ninja-Foodi-SP101UK-8IN1-Mini-Oven-Product-Door-Closed-1200x1600.jpg',
      'items/ninja-sp101/SP101EU_FR_04.jpg',
      'items/ninja-sp101/SP101EU_FR_10.jpg',
      'items/ninja-sp101/SP101EU_FR_02.jpg',
      'items/ninja-sp101/SP101UK_M.jpg',
      'items/ninja-sp101/SP101UK_25.jpg',
    ],
  },
  { id: 'moules-airfryer',  name: 'Moules jetables papier air fryer ×120', brand: 'Kitchen Cook', category: 'kitchen', qty: 120, dims: { w: 20, d: 20, h: 15 }, notes: 'Papier cuisson pour air fryer | Acheté le 14/02/2026' },
  { id: 'freezer',          name: 'Congélateur CHIQ CSD46D4E',     brand: 'CHIQ',     category: 'kitchen',   qty: 1, dims: { w: 45,   d: 47,   h: 50   }, notes: 'Noir, niche séjour', glbPath: 'items/tillreda réfrigérateur indépendant-blanc 43 l/TILLREDA Réfrigérateur indépendant-blanc 43 l.glb', photos: ['items/tillreda réfrigérateur indépendant-blanc 43 l/TILLREDA Réfrigérateur indépendant-blanc 43 l_3d_preview.png'] },

  { id: 'assiette',         name: 'Assiette',                       brand: '',         category: 'kitchen',   qty: 6,  dims: { w: 26,   d: 26,   h: 2    }, notes: 'Placard cuisine — plate plate Ø 26 cm' },
  { id: 'red-plate',        name: 'Assiette rouge carrée',          brand: '',         category: 'kitchen',   qty: 4,  dims: { w: 21,   d: 21,   h: 3    }, glbPath: 'items/red-plate/red-plate.glb', notes: 'Égouttoir LILLHAVET — 21 × 21 cm' },
  { id: 'mug-set',          name: 'Mug',                            brand: '',         category: 'kitchen',   qty: 6,  dims: { w: 9,    d: 12,   h: 9.5  }, notes: 'Placard cuisine — anse incluse' },
  { id: 'philips-hd9318',    name: 'Bouilloire électrique Philips HD9318/20 Série 3000 1.7L', brand: 'Philips', category: 'kitchen', qty: 1, dims: { w: 22.3, d: 16.0, h: 25.3 }, notes: 'Noire, plastique sans BPA, arrêt automatique, témoin lumineux', glbPath: 'items/philips-hd9318/philips-hd9318.glb', url: 'https://www.amazon.fr/dp/B08CXTZF5H', price: '24,99', photos: ['items/philips-hd9318/philips-hd9318_baseColor.jpg', 'items/philips-hd9318/philips-hd9318_3d_preview.png'] },
  { id: 'grifema-gc1001',    name: 'Bouilloire électrique compacte GRIFEMA GC1001 0.8L', brand: 'GRIFEMA', category: 'kitchen', qty: 1, dims: { w: 17.8, d: 12.4, h: 16.8 }, notes: 'Inox brossé & noire, compacte sans fil, protection anti-chauffe', glbPath: 'items/grifema-gc1001/grifema-gc1001.glb', url: 'https://www.amazon.fr/dp/B093BYRMLH', price: '19,99', photos: ['items/grifema-gc1001/grifema-gc1001_baseColor.png', 'items/grifema-gc1001/grifema-gc1001_3d_preview.png'] },
  { id: 'trash-bin',        name: 'Poubelle TATAY Smart Deco 25L',  brand: 'TATAY',    category: 'kitchen',   qty: 1,  dims: { w: 26,   d: 36,   h: 47   }, notes: 'Effet bois, pédale, B0BJQS1P6C', glbPath: 'items/trash-bin/tatay-smart-deco.glb', photos: [
      'items/trash-bin/tatay-smart-deco_0.png',
      'items/trash-bin/tatay-smart-deco_1.png',
      'items/trash-bin/tatay-smart-deco_2.png',
      'items/trash-bin/tatay-smart-deco_3.png',
      'items/trash-bin/tatay-smart-deco_4.png',
      'items/trash-bin/tatay-smart-deco_3d_preview.png',
    ] },

  { id: 'temu-rolling-bin', name: 'Poubelle rouge sur roulettes avec couvercle', brand: 'Temu', price: '29,99', category: 'bathroom', qty: 1, dims: { w: 22.7, d: 23.7, h: 35 }, notes: 'Devant la porte du meuble METOD ouest. Dimensions de la photo ; capacité 26,4 L annoncée non cohérente avec ces dimensions.', glbPath: 'items/temu-rolling-bin/TemuRollingBin.glb', photos: ['items/temu-rolling-bin/preview.png', 'items/temu-rolling-bin/preview-front.png', 'items/temu-rolling-bin/preview-back.png'], url: 'https://www.temu.com/fr/poubelle-g-607499684021065.html' },

  // ── BATHROOM ─────────────────────────────────────────────────────────────────
  { id: 'bathroom-cabinet-west', name: 'METOD Structure élément mural, blanc, 40x37x60 cm (ouest)', brand: 'IKEA', category: 'storage', qty: 1, dims: { w: 40, d: 37.6, h: 60 }, notes: 'Blanc + porte gris brillant + poignée inox 213mm', glbPath: 'items/metod10205534/Metod10205534.glb', url: 'https://www.ikea.com/fr/fr/p/metod-rangement-mural-blanc-10205534/', price: '24', photos: ['items/metod10205534/Metod10205534.jpg', 'items/metod10205534/Metod10205534_1.jpg'] },
  { id: 'bathroom-cabinet-east', name: 'METOD Structure élément mural, blanc, 40x37x60 cm (est)', brand: 'IKEA', category: 'storage', qty: 1, dims: { w: 40, d: 37.6, h: 60 }, notes: 'Blanc + porte gris brillant + poignée inox 213mm', glbPath: 'items/metod10205534/Metod10205534.glb', url: 'https://www.ikea.com/fr/fr/p/metod-rangement-mural-blanc-10205534/', price: '24', photos: ['items/metod10205534/Metod10205534.jpg', 'items/metod10205534/Metod10205534_2.jpg'] },
  { id: 'ringhult-door-sdb',    name: 'RINGHULT Porte, brillant gris clair, 40x60 cm', brand: 'IKEA', category: 'decor', qty: 2, dims: { w: 40, d: 1.7, h: 60 }, notes: 'Porte meubles SDB ouest et est', glbPath: 'items/ringhult60327137/Ringhult60327137-40x60.glb', url: 'https://www.ikea.com/fr/fr/p/ringhult-porte-brillant-gris-clair-60327137/', price: '25', photos: ['items/ringhult60327137/Ringhult60327137.jpg', 'items/ringhult60327137/Ringhult60327137-sdb_1.jpg', 'items/ringhult60327137/Ringhult60327137-sdb_2.jpg', 'items/ringhult60327137/Ringhult60327137-sdb_3.jpg'] },
  { id: 'shower',           name: 'Cabine de douche 71×71',         brand: '',         category: 'bathroom',  qty: 1, dims: { w: 71,   d: 71,   h: 200  }, notes: 'Shower tray + VALLAMOSSE barre douchette + mitigeur thermostatique + porte', glbPath: 'items/shower/shower.glb', photos: ['items/shower/shower_3d_preview.png'] },
  { id: 'toilet-plunger-red', name: 'Débouche-toilettes à ventouse, manche rouge', brand: '', category: 'bathroom', qty: 1, dims: { w: 13.48, d: 13.5, h: 20.84 }, glbPath: 'items/toilet-plunger/ToiletPlunger.glb', photos: ['items/toilet-plunger/preview-three-quarter.png', 'items/toilet-plunger/preview-front.png', 'items/toilet-plunger/preview-back.png', 'items/toilet-plunger/reference.jpg'], notes: 'Ventouse noire creuse, manche ergonomique rouge à rainures diagonales et pommeau ovale. Modèle original Assem002.STL converti depuis les millimètres, manche recoloré en rouge. Dimensions issues du modèle source.' },
  { id: 'toilet',           name: 'WC President Horizontal Outlet', brand: '',         category: 'bathroom',  qty: 1, dims: { w: 40,   d: 70,   h: 80   }, notes: 'Sortie horizontale', glbPath: 'items/president-toilet/president-toilet.glb', photos: ['items/president-toilet/president-toilet_3d_preview.png'] },
  { id: 'water-heater',     name: 'Chauffe-eau 100L (Ballon eau chaude)', brand: '', category: 'bathroom', qty: 1, dims: { w: 56, d: 56, h: 65 }, notes: 'Cylindrique, mural, vertical', glbPath: 'items/water-heater/water-heater.glb', photos: ['items/water-heater/water-heater_3d_preview.png'] },
  { id: 'oral-b-toothbrush',      name: 'Brosse à dents électrique Oral-B', brand: 'Oral-B', category: 'bathroom', qty: 2, dims: { w: 2.5, d: 3.6, h: 21.6 }, notes: 'Brosse rechargeable avec socle chargeur, SDB vasque', glbPath: 'items/oral-b-vitality-red/oral-b-vitality-red.glb', photos: ['items/oral-b-vitality-red/oral-b-vitality-red_3d_preview.png'] },
  { id: 'oral-b-toothbrush-head', name: 'Tête de brosse à dents Oral-B',    brand: 'Oral-B', category: 'bathroom', qty: 6, dims: { w: 1.6, d: 2.1, h: 7.2 }, notes: 'Recharge brosse électrique', glbPath: 'items/oral-b-toothbrush-head/oral-b-toothbrush-head.glb' },
  { id: 'philips-mg9558',   name: 'Tondeuse Philips MG9558/15 Series 9000', brand: 'Philips', category: 'bathroom', qty: 1, dims: { w: 4.5, d: 4.5, h: 22 }, notes: 'Multi-groomer 13 accessoires — barbe, corps, visage — IPX7, 120 min autonomie, 1h charge — SDB vasque', glbPath: 'items/philips-mg9558/oneblade.glb' },
  { id: 'cecotec-readywarm-2000', name: 'Cecotec Chauffage Céramique SDB ReadyWarm 2000 Max Box Connected', brand: 'Cecotec', category: 'bathroom', qty: 1, dims: { w: 75, d: 18, h: 31.4 }, price: '62,90', notes: '2000 W, Écran LED, Thermostat Réglable, Wifi, Protection IP22, Minuterie, SDB mural', url: 'https://www.amazon.fr/dp/B0BPYSL4T6', glbPath: 'items/cecotec-readywarm/cecotec-readywarm.glb', photos: ['items/cecotec-readywarm/photo_1.jpg', 'items/cecotec-readywarm/photo_2.jpg', 'items/cecotec-readywarm/photo_3.jpg', 'items/cecotec-readywarm/photo_4.jpg', 'items/cecotec-readywarm/photo_5.jpg', 'items/cecotec-readywarm/cecotec-readywarm_3d_preview.png'] },
  { id: 'bathtub',          name: 'Cuve de bain pliable Circre Qi', brand: 'Circre Qi', category: 'bathroom',  qty: 1, dims: { w: 150,  d: 70,   h: 50   }, price: '79,99', notes: 'Baignoire pliable isolée en ABS/PVC, spa grand espace, jardin', glbPath: 'items/bathtub/bathtub.glb', url: 'https://www.temu.com/fr/g-601101104966301.html', photos: ['items/bathtub/bathtub_1.jpg'] },
  { id: 'bird-feeder',      name: 'Mangeoire à oiseaux',            brand: '',         category: 'decor',     qty: 1, dims: { w: 20,   d: 20,   h: 35   }, notes: "Suspendue sous le balcon dans l'angle Nord-Ouest du jardin", glbPath: 'items/bird_feeder/bird_feeder.glb' },

  // ── CLOTHING ─────────────────────────────────────────────────────────────────
  { id: 'salopette',        name: 'Salopette noire',                brand: '',         category: 'clothing',  qty: 1, dims: { w: 6,   d: 40,  h: 150 }, notes: 'Noire, suspendue', glbPath: 'characters/clothing/salopette-noir.glb' },
  { id: 'baseball-cap',     name: 'Casquette baseball',             brand: '',         category: 'clothing',  qty: 3, dims: { w: 20,  d: 25,  h: 15  }, notes: '3 casquettes rouges sur portant', glbPath: 'characters/accessories/baseball_cap.glb' },
  { id: 'trucker-cap-red',  name: 'Casquette camionneur rouge',     brand: 'Temu',     category: 'clothing',  qty: 12, dims: { w: 18.5, d: 29.8, h: 18.0 }, notes: '12 casquettes trucker rouges à panneau avant en tissu et filet arrière respirant snapback (distinctes des casquettes baseball)', glbPath: 'items/trucker-cap-red/TruckerCapRed.glb', photos: ['items/trucker-cap-red/trucker-cap-red.jpg'], url: 'https://www.temu.com/fr/g-605711652201004.html' },
  { id: 'backpack',         name: 'Sac à dos roll-top rouge', brand: 'Temu', category: 'clothing', qty: 2, dims: { w: 37.2, d: 16.8, h: 51.5 }, glbPath: 'items/backpack/Backpack.glb', photos: ['items/backpack/Backpack.jpg'], url: 'https://www.temu.com/fr/g-601099541456567.html', notes: 'Sac à dos roll-top rouge avec poche frontale zippée, rabat à boucle et poignées tote (sans étiquette), mur A' },
  { id: 'sneakers-red',     name: 'Sneakers rouges (full rouge)',   brand: '',         category: 'clothing',  qty: 4, dims: { w: 24.6, d: 28.8, h: 13.5 }, notes: 'Paire de baskets full rouge, range-chaussures mur A', glbPath: 'items/sneakers-red/SneakersRed.glb', photos: ['items/sneakers-red/SneakersRed.jpg', 'items/sneakers-red/SneakersRed_1.jpg', 'items/sneakers-red/SneakersRed_2.jpg'] },
  {
    id: 'jordan-hex-mule',
    name: 'Jordan Hex Mule SP',
    brand: 'Nike/Jordan',
    category: 'clothing',
    qty: 2,
    dims: { w: 28.7, d: 29.1, h: 10.5 },
    price: '38,97',
    glbPath: 'items/jordan-hex-mule/JordanHexMule.glb',
    photos: [
      'items/jordan-hex-mule/hex_mule_top.png',
      'items/jordan-hex-mule/hex_mule_sole.png',
      'items/jordan-hex-mule/hex_mule_0.jpg',
      'items/jordan-hex-mule/stockx-Product.jpg',
      'items/jordan-hex-mule/stockx_angle_01.jpg',
      'items/jordan-hex-mule/stockx_angle_10.jpg',
      'items/jordan-hex-mule/stockx_angle_19.jpg',
      'items/jordan-hex-mule/stockx_angle_28.jpg',
      'items/jordan-hex-mule/JordanHexMule_3d_preview.png',
    ],
    url: 'https://www.kickscrew.com/en-FR/products/wmns-air-jordan-hex-mule-sp-university-red-fj0603-600',
    description: "Jordan Hex Mule SP — Chaussure pour femme, coloris University Red/University Red, taille 44.5, modèle FJ0603-600. Prix d'origine : 64,99 €, remisé à 38,97 €.",
    notes: `Paire, University Red, taille 44.5, FJ0603-600.

Commandes & Suivi :
• Achat en ligne : 15 févr. 2024
  Commande C01367105643 — 38,97 € (prix initial : 64,99 €)
  Statut : Prête à être retirée (Expédition : 1 sur 1)
  Article : Jordan Hex Mule SP, Chaussure pour femme, University Red/University Red, Taille 44.5, Modèle FJ0603-600

• Achat en ligne : 07 févr. 2024
  Commande C01364151153 — 38,97 € (prix initial : 64,99 €)
  Statut : Retour terminé
  Article : Jordan Hex Mule SP, Chaussure pour femme, University Red/University Red, Taille 44.5, Modèle FJ0603-600`
  },
  { id: 'summer-outdoor-boot', name: "Baskets bottes d'été",       brand: 'Temu',        category: 'clothing', qty: 2, dims: { w: 22,   d: 30,   h: 19  }, notes: "Paire, bottes d'extérieur fermeture à crochets, rouge", url: 'https://www.temu.com/fr/chaussures-d%C3%A9contract%C3%A9es-et-confortables-pour-hommes-bottes-d-ext%C3%A9rieur-fermeture-%C3%A0-crochets-l%C3%A9g%C3%A8res-polyvalentes-et-tendance-g-601102843756024.html', photos: ['items/summer-boot/summer-boot-1.png', 'items/summer-boot/summer-boot-2.png', 'items/summer-boot/summer-boot-3.png'] },
  { id: 'winter-outdoor-boot', name: "Baskets montantes d'hiver à semelle ressort (rouge, EU 46)", brand: 'Temu',        category: 'clothing', qty: 1, price: '39,49', dims: { w: 26, d: 32.9, h: 19.2 }, glbPath: 'items/winter-boot/WinterOutdoorBoot.glb', notes: "Paire de baskets montantes d'hiver (taille 46 / US 12, pied 29,2 cm), empeigne similicuir PU rouge grainé à double lanière velcro et découpe cheville en U, doublure tissu respirant, semelle PVC rouge brillante à colonnes amortissantes et pare-choc bout caoutchouc noir.", url: 'https://www.temu.com/goods.html?goods_id=601104493609792&sku_id=17615034032489', photos: ['items/winter-boot/winter-boot-1.jpg', 'items/winter-boot/winter-boot-2.jpg'] },
  { id: 'tshirt-noir-L',   name: 'T-shirt noir (pack ×6) taille L', brand: 'Temu',       category: 'clothing', qty: 6, dims: { w: 79.79, d: 70.00, h: 1.76 }, glbPath: 'items/tshirt-noir/TShirtBlackFlatL.glb', notes: 'Pack 6 t-shirts noirs, L — goods_id 601100392589571. GLB à plat en coton noir, col en V, coutures et plis ; dimensions estimées. Version suspendue utilisée dans la scène, dont trois sur le séchoir 16 pinces du MACKAPÄR.', photos: ['items/tshirt-noir/tshirt-noir-1.jpg', 'items/tshirt-noir/tshirt-noir-2.jpg', 'items/tshirt-noir/tshirt-noir-3.jpg', 'items/tshirt-noir/tshirt-noir-4.jpg', 'items/tshirt-noir/tshirt-noir-5.jpg', 'items/tshirt-noir/tshirt-noir-6.jpg', 'items/tshirt-noir/tshirt-noir-7.jpg', 'items/tshirt-noir/tshirt-noir-8.jpg', 'items/tshirt-noir/tshirt-noir-9.jpg', 'items/tshirt-noir/tshirt-noir-10.jpg', 'items/tshirt-noir/tshirt-noir-11.jpg', 'items/tshirt-noir/tshirt-noir-12.jpg', 'items/tshirt-noir/tshirt-noir-13.jpg'] },
  { id: 'tshirt-noir-XL',  name: 'T-shirt noir (pack ×6) taille XL', brand: 'Temu',      category: 'clothing', qty: 6, dims: { w: 82.98, d: 72.80, h: 1.83 }, glbPath: 'items/tshirt-noir/TShirtBlackFlatXL.glb', notes: 'Pack 6 t-shirts noirs, XL — goods_id 601100392589571. GLB à plat en coton noir, col en V, coutures et plis ; dimensions estimées. Version suspendue utilisée dans la scène, dont trois sur le séchoir 16 pinces du MACKAPÄR.', photos: ['items/tshirt-noir/tshirt-noir-1.jpg', 'items/tshirt-noir/tshirt-noir-2.jpg', 'items/tshirt-noir/tshirt-noir-3.jpg', 'items/tshirt-noir/tshirt-noir-4.jpg', 'items/tshirt-noir/tshirt-noir-5.jpg', 'items/tshirt-noir/tshirt-noir-6.jpg', 'items/tshirt-noir/tshirt-noir-7.jpg', 'items/tshirt-noir/tshirt-noir-8.jpg', 'items/tshirt-noir/tshirt-noir-9.jpg', 'items/tshirt-noir/tshirt-noir-10.jpg', 'items/tshirt-noir/tshirt-noir-11.jpg', 'items/tshirt-noir/tshirt-noir-12.jpg', 'items/tshirt-noir/tshirt-noir-13.jpg'] },
  {"id": "maillot-coreen-inyeong", "name": "Maillot Corée domicile 2022/23 — INYEONG 24", "brand": "Nike / KFA", "category": "decor", "qty": 1, "dims": {"w": 54.759, "d": 8.794, "h": 77.948}, "glbPath": "items/korea-2022-inyeong/Korea2022Inyeong.glb", "photos": ["items/korea-2022-inyeong/product-front.jpg", "items/korea-2022-inyeong/product-back.jpg", "items/korea-2022-inyeong/preview-three-quarter.png", "items/korea-2022-inyeong/preview-front.png", "items/korea-2022-inyeong/preview-back.png"], "location": "Mur Est, suspendu sur cintre SPRUTTIG", "notes": "Domicile Corée 2022/23 : rouge, col polo noir, manches tigre, Swoosh et écusson KOREA noirs, sans écusson bleu ni logo Stüssy. Flocage personnalisé INYEONG 24. Corps cousu simulé dans Blender Cloth sur 90 images avec auto-collision, puis figé. Col renforcé structuré. Dimensions estimées, mesurées avec le cintre inclus.", "url": "https://about.nike.com/en/newsroom/releases/introducing-nike-s-2022-men-s-national-team-collections/1000"},
  {"id": "calecon-rouge", "name": "Caleçon long rouge — ouverture avant", "brand": "Temu", "category": "clothing", "qty": 20, "dims": {"w": 39.0, "d": 6.023, "h": 33.473}, "glbPath": "items/red-boxers/RedBoxers.glb", "photos": ["items/red-boxers/product-1.jpg", "items/red-boxers/product-2.jpg", "items/red-boxers/product-3.jpg", "items/red-boxers/RedBoxers-three-quarter.png", "items/red-boxers/RedBoxers-front.png", "items/red-boxers/RedBoxers-back.png"], "url": "https://www.temu.com/fr/g-606349186417358.html", "location": "10 sur le séchoir 20 pinces — barre basse MACKAPÄR", "notes": "20 caleçons dans le stock existant, dont 10 suspendus sur une rangée de pinces. Photos commerciales de la variante Gris foncé ; modèle 3D rouge demandé, ceinture élastique, poche et ouverture avant, jambes longues et coutures. Dimensions estimées."},
  {"id": "chaussette-rouge", "name": "Paire de chaussettes fines rouges", "brand": "", "category": "clothing", "qty": 10, "dims": {"w": 15.163, "d": 12.013, "h": 21.695}, "glbPath": "items/red-socks/RedSocksPair.glb", "photos": ["items/red-socks/RedSocksPair-three-quarter.png", "items/red-socks/RedSocksPair-front.png", "items/red-socks/RedSocksPair-back.png"], "location": "Séchoir 20 pinces — barre basse MACKAPÄR", "notes": "10 paires : deux chaussettes par pince sur la même rangée, face aux 10 caleçons. Modèle rouge en maille, talon formé et bord-côte. Dimensions estimées ; une paire par aperçu."},


  { id: 'kejserlig90511501', name: "KEJSERLIG mug, rose foncé, 30 cl", brand: 'IKEA', category: 'decor', qty: 1, dims: { w: 8, d: 8, h: 9.5 }, glbPath: 'items/kejserlig90511501/Kejserlig90511501.glb', photos: ['items/kejserlig90511501/Kejserlig90511501.jpg', 'items/kejserlig90511501/Kejserlig90511501_1.jpg', 'items/kejserlig90511501/Kejserlig90511501_2.jpg'], url: 'https://www.ikea.cn/cn/en/p/kejserlig-mug-dark-pink-90511501/', notes: 'IKEA KEJSERLIG 30 cl rose foncé/rouge — Bureau 2' },
  { id: 'mannequin-head',   name: 'Tête de mannequin',              brand: '',         category: 'decor',     qty: 5, dims: { w: 41,  d: 22,  h: 45  }, notes: '1 Kallax NW, 1 Kallax NE, 1 Meuble T, 1 Lack, 1 Meuble Ola' },
  { id: 'lamp-ola',         name: 'Lampe OLA',                      brand: 'IKEA',     category: 'lighting',     qty: 1, dims: { w: 30,  d: 30,  h: 120 }, notes: 'Sur pied, meuble TV', glbPath: 'items/lamp-ola/lamp-ola.glb', photos: ['items/lamp-ola/lamp-ola_3d_preview.png'] },

  { id: 'potted-palm',      name: 'Palmier en pot',                 brand: '',         category: 'decor',     qty: 1, dims: { w: 60,  d: 60,  h: 150 }, notes: 'Jardin, entre canapé et desserte', glbPath: 'items/plant-monstera/potted_palm.glb', photos: ['items/plant-monstera/potted_palm_3d_preview.png'] },
  { id: 'yucca-elephantipes', name: 'YUCCA ELEPHANTIPES plante naturelle, Yucca/2 tiges, 24 cm', brand: 'IKEA', category: 'decor', qty: 1, dims: { w: 50, d: 50, h: 140 }, notes: 'Jardin, derrière la baignoire', glbPath: 'items/yucca10329308/Yucca10329308.glb', url: 'https://www.ikea.com/fr/fr/p/yucca-elephantipes-plante-naturelle-yucca-2-tiges-10329308/', price: '24,99', photos: ['items/yucca10329308/Yucca10329308.jpg'] },
  { id: 'palm-leaf',        name: 'Feuille de palmier artificielle', brand: '',        category: 'decor',     qty: 1, dims: { w: 40,  d: 40,  h: 80  }, notes: 'Plante artificielle Palm_Leaf1', glbPath: 'items/plant-monstera/plant-monstera.glb', photos: ['items/plant-monstera/plant-monstera_3d_preview.png'] },
  { id: 'jogging-suit',     name: 'Jogging suit',                   brand: '',         category: 'clothing',  qty: 1, dims: { w: 40,  d: 20,  h: 170 }, notes: 'Jardin, près de la baignoire', glbPath: 'characters/clothing/realistic_human_cloths.glb' },

  // ── CONSOMABLES ───────────────────────────────────────────────────────────────
  // Produits du quotidien rachetés régulièrement (1×/an minimum)
  {"id": "cons-papier-toilette", "name": "Papier toilette — rouleau", "brand": "", "category": "consumable", "qty": 8, "dims": {"w": 11, "d": 11, "h": 10}, "frequency": "mensuel", "stock": 8, "location": "Réservoir WC, DRÖNA SDB Ouest et tablette du placard SDB", "glbPath": "items/toilet-paper-roll/toilet-paper-roll.glb", "photos": ["items/toilet-paper-roll/preview-three-quarter.png", "items/toilet-paper-roll/preview-front.png", "items/toilet-paper-roll/preview-back.png"], "notes": "Un sur le réservoir à gauche de la chasse, un dans le DRÖNA SDB Ouest et six sur la tablette du placard SDB. GLB généré en Python/Blender : mandrin creux en carton, papier blanc gaufré et couches roulées. Dimensions standard estimées ; modèle unitaire."},
  {"id": "cons-sopalin", "name": "Essuie-tout — rouleau", "brand": "", "category": "consumable", "qty": 6, "dims": {"w": 11.5, "d": 11.5, "h": 25}, "frequency": "mensuel", "stock": 6, "location": "DRÖNA SDB Ouest, KALLAX cuisine et tablette du placard SDB", "glbPath": "items/paper-towel-roll/paper-towel-roll.glb", "photos": ["items/paper-towel-roll/preview-three-quarter.png", "items/paper-towel-roll/preview-front.png", "items/paper-towel-roll/preview-back.png"], "notes": "Un dans le DRÖNA SDB Ouest, un dans la case du KALLAX à côté du Cif, quatre sur la tablette du placard SDB. GLB généré en Python/Blender : mandrin creux en carton, papier blanc gaufré et couches roulées. Dimensions standard estimées ; modèle unitaire."},
  { id: 'cons-mouchoirs',       name: 'Mouchoirs (étui 10)',        brand: '',         category: 'consumable', qty: 1, dims: { w: 22, d: 12, h: 8  }, frequency: 'mensuel',    stock: 5,  location: 'Placard SDB',     notes: 'Étui 10 paquets' },
  {"id": "cons-dentifrice", "name": "Signal Integral 8 Dentifrice Nature Elements Coco 75ml", "brand": "Signal", "category": "consumable", "qty": 2, "dims": {"w": 4.3, "d": 2.62, "h": 18.5}, "price": "1,69", "url": "https://www.amazon.fr/dp/B0785FQDJG?th=1", "location": "TISKEN lavabo et douche", "description": "Découvrez le dentifrice Signal Integral 8 Nature Elements Coco     La formule de ce dentifrice vous procure des dents plus blanches     Le dentifrice Signal Nature Elements Coco est composé à 96 % d'ingrédients d'origine naturelle     Ce dentifrice contient du Zinc Minéral d'origine naturelle pour une action antibactérienne efficace     Ce dentifrice vous offre un parfum fruité et frais infusé à l’extrait naturel de coco, avec des notes mentholées     Nos conseils Signal : brossez-vous les dents après chaque repas, changez de brosse à dents Signal tous les 2 à 3 mois et consultez votre dentiste au moins 2 fois par an.", "notes": "Prix relevé dans Chrome : 1,69 € à l’unité. Modèle Blender unitaire sans carton ni emballage de lot, impression issue des photos Amazon. Dimensions du modèle estimées hors emballage. Un tube de 75 ml dans chacun des deux TISKEN.", "glbPath": "items/signal-nature-elements-coco/signal-nature-elements-coco.glb", "photos": ["items/signal-nature-elements-coco/product-1.jpg", "items/signal-nature-elements-coco/product-2.jpg", "items/signal-nature-elements-coco/product-3.jpg", "items/signal-nature-elements-coco/product-4.jpg", "items/signal-nature-elements-coco/product-5.jpg", "items/signal-nature-elements-coco/product-6.jpg", "items/signal-nature-elements-coco/product-7.jpg", "items/signal-nature-elements-coco/product-8.jpg", "items/signal-nature-elements-coco/preview-three-quarter.png", "items/signal-nature-elements-coco/preview-front.png", "items/signal-nature-elements-coco/preview-back.png"], "stock": 2, "frequency": "mensuel"},
  { id: 'cons-tete-brosse-elec', name: 'Tête de brosse à dents électrique', brand: '', category: 'consumable', qty: 1, dims: { w: 2.5, d: 2.5, h: 8.5 }, frequency: 'trimestriel', stock: 4, location: 'SDB vasque',      notes: 'Recharge brosse à dents électrique — changer tous les 3 mois' },
  { id: 'cons-savon',           name: 'Savon liquide 250 ml',       brand: '',         category: 'consumable', qty: 1, dims: { w: 6,  d: 6,  h: 18 }, frequency: 'mensuel',    stock: 1,  location: 'SDB vasque',      notes: 'Distributeur TACKAN' },
  { id: 'cons-shampoing',       name: 'Shampoing 400 ml',           brand: '',         category: 'consumable', qty: 1, dims: { w: 7,  d: 7,  h: 22 }, frequency: 'mensuel',    stock: 1,  location: 'SDB douche',      notes: 'Flacon' },
  { id: 'cons-creme-peau',      name: 'Crème pour la peau',         brand: '',         category: 'consumable', qty: 1, dims: { w: 7,  d: 4,  h: 15 }, frequency: 'mensuel',    stock: 1,  location: 'SDB vasque',      notes: 'Hydratante visage/corps' },
  { id: 'cons-liquide-vaisselle', name: 'Liquide vaisselle 1 L',    brand: '',         category: 'consumable', qty: 1, dims: { w: 8,  d: 6,  h: 28 }, frequency: 'mensuel',    stock: 1,  location: 'Cuisine évier',   notes: 'Flacon' },
  { id: 'cons-pizza',           name: 'Pizza surgelée',             brand: '',         category: 'consumable', qty: 4, dims: { w: 30, d: 30, h: 3  }, frequency: 'hebdo',      stock: 4,  location: 'Congélateur',     notes: 'Pizza 4 fromages / margherita' },
  { id: 'cons-pates',           name: 'Pâtes 500 g',                brand: '',         category: 'consumable', qty: 3, dims: { w: 8,  d: 6,  h: 25 }, frequency: 'hebdo',      stock: 3,  location: 'Placard cuisine', notes: 'Penne / spaghetti / fusilli' },
  { id: 'cons-riz',             name: 'Riz 1 kg',                   brand: '',         category: 'consumable', qty: 1, dims: { w: 14, d: 8,  h: 22 }, frequency: 'mensuel',    stock: 1,  location: 'Placard cuisine', notes: 'Basmati / long grain' },
  { id: 'cons-lait',            name: 'Lait 1 L',                   brand: '',         category: 'consumable', qty: 2, dims: { w: 7,  d: 7,  h: 23 }, frequency: 'hebdo',      stock: 2,  location: 'Frigo',           notes: 'Brique UHT demi-écrémé' },
  { id: 'cons-beurre',          name: 'Beurre 250 g',               brand: '',         category: 'consumable', qty: 1, dims: { w: 11, d: 7,  h: 5  }, frequency: 'mensuel',    stock: 1,  location: 'Frigo',           notes: 'Plaquette demi-sel' },
  { id: 'cons-oeufs',           name: 'Œufs (boîte 6)',             brand: '',         category: 'consumable', qty: 1, dims: { w: 17, d: 11, h: 8  }, frequency: 'hebdo',      stock: 1,  location: 'Frigo',           notes: 'Bio plein air' },
  { id: 'cons-fromage',         name: 'Fromage râpé 200 g',         brand: '',         category: 'consumable', qty: 1, dims: { w: 18, d: 12, h: 4  }, frequency: 'hebdo',      stock: 1,  location: 'Frigo',           notes: 'Emmental / gruyère' },
  { id: 'cons-pain',            name: 'Pain (baguette)',            brand: '',         category: 'consumable', qty: 1, dims: { w: 65, d: 6,  h: 6  }, frequency: 'hebdo',      stock: 1,  location: 'Cuisine plan',    notes: 'Tradition' },
  { id: 'cons-cafe',            name: 'Café moulu 250 g',           brand: '',         category: 'consumable', qty: 1, dims: { w: 11, d: 6,  h: 16 }, frequency: 'mensuel',    stock: 1,  location: 'Placard cuisine', notes: 'Arabica' },
  { id: 'cons-huile',           name: "Huile d'olive 1 L",          brand: '',         category: 'consumable', qty: 1, dims: { w: 9,  d: 9,  h: 30 }, frequency: 'mensuel',    stock: 1,  location: 'Placard cuisine', notes: 'Vierge extra' },
  { id: 'cons-sel',             name: 'Sel 1 kg',                   brand: '',         category: 'consumable', qty: 1, dims: { w: 12, d: 6,  h: 18 }, frequency: 'annuel',     stock: 1,  location: 'Placard cuisine', notes: 'Fin / gros' },
  { id: 'cons-poivre',          name: 'Poivre (moulin)',            brand: '',         category: 'consumable', qty: 1, dims: { w: 5,  d: 5,  h: 15 }, frequency: 'annuel',     stock: 1,  location: 'Placard cuisine', notes: 'Moulin réutilisable' },
  { id: 'cons-sucre',           name: 'Sucre 1 kg',                 brand: '',         category: 'consumable', qty: 1, dims: { w: 14, d: 8,  h: 18 }, frequency: 'trimestriel', stock: 1, location: 'Placard cuisine', notes: 'Blanc en poudre' },
  { id: 'cons-farine',          name: 'Farine 1 kg',                brand: '',         category: 'consumable', qty: 1, dims: { w: 16, d: 10, h: 22 }, frequency: 'trimestriel', stock: 1, location: 'Placard cuisine', notes: 'T55' },
  { id: 'cons-nutella',         name: 'Nutella 400 g',              brand: 'Ferrero',  category: 'consumable', qty: 1, dims: { w: 9,  d: 9,  h: 12 }, frequency: 'mensuel',    stock: 1,  location: 'Placard cuisine', notes: 'Pot' },
  { id: 'cons-chocolat',        name: 'Chocolat (tablette)',        brand: '',         category: 'consumable', qty: 2, dims: { w: 17, d: 8,  h: 1  }, frequency: 'hebdo',      stock: 2,  location: 'Placard cuisine', notes: 'Noir 70%' },
  { id: 'cons-herbes-provence', name: 'Herbes de Provence',         brand: '',         category: 'consumable', qty: 1, dims: { w: 5,  d: 5,  h: 10 }, frequency: 'annuel',     stock: 1,  location: 'Placard cuisine', notes: 'Pot mélange séché' },
  { id: 'cons-ketchup',         name: 'Ketchup 560 g',              brand: 'Heinz',    category: 'consumable', qty: 1, dims: { w: 7,  d: 7,  h: 23 }, frequency: 'mensuel',    stock: 1,  location: 'Frigo',           notes: 'Bouteille squeeze' },
  { id: 'cons-mayo',            name: 'Mayonnaise 470 ml',          brand: '',         category: 'consumable', qty: 1, dims: { w: 7,  d: 7,  h: 20 }, frequency: 'mensuel',    stock: 1,  location: 'Frigo',           notes: 'Bouteille squeeze' },
  { id: 'cons-olives',          name: 'Olives sans noyau 200 g',    brand: '',         category: 'consumable', qty: 1, dims: { w: 8,  d: 8,  h: 10 }, frequency: 'mensuel',    stock: 1,  location: 'Placard cuisine', notes: 'Bocal vert ou noir' },
  { id: 'cons-saucisson',       name: 'Saucisson sec',              brand: '',         category: 'consumable', qty: 1, dims: { w: 6,  d: 6,  h: 25 }, frequency: 'mensuel',    stock: 1,  location: 'Placard cuisine', notes: 'Pièce sèche' },
  { id: 'cons-desperado',       name: 'Desperados 33 cl',           brand: 'Desperados', category: 'consumable', qty: 6, dims: { w: 6,  d: 6,  h: 23 }, frequency: 'hebdo',    stock: 6,  location: 'Frigo',           notes: 'Bouteille bière tequila' },
  { id: 'cons-vodka',           name: 'Vodka 70 cl',                brand: '',         category: 'consumable', qty: 1, dims: { w: 8,  d: 8,  h: 30 }, frequency: 'trimestriel', stock: 1, location: 'Placard cuisine', notes: 'Bouteille' },
  { id: 'cons-redbull',         name: 'Redbull 25 cl',              brand: 'Red Bull', category: 'consumable', qty: 4, dims: { w: 5,  d: 5,  h: 14 }, frequency: 'hebdo',      stock: 4,  location: 'Frigo',           notes: 'Canette' },
  { id: 'cons-sirop',           name: 'Sirop 75 cl',                brand: '',         category: 'consumable', qty: 1, dims: { w: 8,  d: 8,  h: 28 }, frequency: 'trimestriel', stock: 1, location: 'Placard cuisine', notes: 'Bouteille — menthe / grenadine' },
  { id: 'cons-coca',            name: 'Coca-Cola 1,5 L',            brand: 'Coca-Cola', category: 'consumable', qty: 2, dims: { w: 9,  d: 9,  h: 33 }, frequency: 'hebdo',      stock: 2,  location: 'Frigo',           notes: 'Bouteille PET' },
  { id: 'cons-javel-cif',       name: 'Javel 5 en 1 Cif',           brand: 'Cif',       category: 'consumable', qty: 1, dims: { w: 8,  d: 8,  h: 28 }, frequency: 'mensuel',    stock: 1,  location: 'Placard SDB',     notes: 'Spray nettoyant multi-surfaces' },
  { id: 'cons-cif-creme-plaque', name: 'Cif Crème Plaque / Four',   brand: 'Cif',       category: 'consumable', qty: 1, dims: { w: 7,  d: 7,  h: 22 }, frequency: 'mensuel',    stock: 1,  location: 'Placard cuisine', notes: 'Crème abrasive nettoyage plaques de cuisson et four' },
  { id: 'cons-nett-canalisation', name: 'Nettoyant Canalisation',    brand: '',          category: 'consumable', qty: 1, dims: { w: 8,  d: 8,  h: 25 }, frequency: 'mensuel',    stock: 1,  location: 'Placard SDB',     notes: 'Déboucheur / entretien canalisations' },
  { id: 'cons-gel-wc',           name: 'Gel WC',                     brand: '',          category: 'consumable', qty: 1, dims: { w: 8,  d: 8,  h: 22 }, frequency: 'mensuel',    stock: 1,  location: 'WC',              notes: 'Gel nettoyant WC' },
  { id: 'cons-anticalcaire',     name: 'Produit Anticalcaire',        brand: '',          category: 'consumable', qty: 1, dims: { w: 8,  d: 8,  h: 22 }, frequency: 'mensuel',    stock: 1,  location: 'Placard SDB',     notes: 'Détartrant' },
  { id: 'cons-javel-pur',        name: 'Javel Pur',                   brand: '',          category: 'consumable', qty: 1, dims: { w: 8,  d: 8,  h: 28 }, frequency: 'mensuel',    stock: 1,  location: 'Placard SDB',     notes: 'Eau de javel concentrée' },
  { id: 'cons-desodo-gaz',      name: 'Désodorisant spray gas',      brand: '',          category: 'consumable', qty: 1, dims: { w: 6,  d: 6,  h: 17 }, frequency: 'mensuel',    stock: 1,  location: 'WC',              notes: 'Aérosol' },
  { id: 'cons-desodo-liquide',  name: 'Désodorisant liquide',        brand: '',          category: 'consumable', qty: 1, dims: { w: 5,  d: 5,  h: 12 }, frequency: 'mensuel',    stock: 1,  location: 'WC',              notes: 'Diffuseur flacon' },
  { id: 'cons-nems',            name: 'Nems surgelés',               brand: '',          category: 'consumable', qty: 4, dims: { w: 25, d: 15, h: 5  }, frequency: 'hebdo',      stock: 4,  location: 'Congélateur',     notes: 'Sachet' },
  { id: 'cons-nems-porc',       name: 'Nems porc',                   brand: '',          category: 'consumable', qty: 1, dims: { w: 25, d: 15, h: 5  }, frequency: 'hebdo',      stock: 1,  location: 'Congélateur',     notes: 'Sachet surgelé' },
  { id: 'cons-nems-veggie',     name: 'Nems végétariens',            brand: '',          category: 'consumable', qty: 1, dims: { w: 25, d: 15, h: 5  }, frequency: 'hebdo',      stock: 1,  location: 'Congélateur',     notes: 'Sachet surgelé' },
  { id: 'cons-merguez',         name: 'Merguez',                     brand: '',          category: 'consumable', qty: 1, dims: { w: 20, d: 15, h: 5  }, frequency: 'hebdo',      stock: 1,  location: 'Congélateur',     notes: 'Sachet' },
  { id: 'cons-brochette-poulet', name: 'Brochette de poulet',        brand: '',          category: 'consumable', qty: 1, dims: { w: 20, d: 15, h: 5  }, frequency: 'hebdo',      stock: 1,  location: 'Congélateur',     notes: 'Sachet' },
  { id: 'cons-brochette-poulet-provencal', name: 'Brochette poulet façon provençal sous vide', brand: '', category: 'consumable', qty: 3, dims: { w: 22, d: 8, h: 4 }, frequency: 'hebdo', stock: 3, location: 'Frigo', notes: 'Sachet sous vide individuel' },
  { id: 'cons-semoule',         name: 'Semoule de blé 500 g',        brand: '',          category: 'consumable', qty: 1, dims: { w: 15, d: 8,  h: 22 }, frequency: 'mensuel',    stock: 1,  location: 'Placard cuisine', notes: 'Paquet' },
  { id: 'cons-lame-rasoir-elec', name: 'Lame rasoir électrique',     brand: 'Philips',   category: 'consumable', qty: 1, dims: { w: 10, d: 10, h: 5  }, frequency: 'annuel',     stock: 1,  location: 'SDB vasque',      notes: 'Tête de remplacement' },
  { id: 'cons-lingette-lavante', name: 'Lingettes lavantes',         brand: '',          category: 'consumable', qty: 1, dims: { w: 15, d: 10, h: 8  }, frequency: 'mensuel',    stock: 1,  location: 'SDB',             notes: 'Paquet' },
  {
    id: 'cons-chicoree',
    name: 'Chicorée Café Bellarom — Lidl (62 tasses)',
    brand: 'Bellarom',
    category: 'consumable',
    qty: 1,
    stock: 1,
    frequency: 'mensuel',
    location: 'Kallax cuisine — case droite sous le four',
    dims: { w: 9.24, d: 9.24, h: 14.8 },
    glbPath: 'items/bellarom-chicoree-cafe/BellaromChicoreeCafe.glb',
    photos: [
      'items/bellarom-chicoree-cafe/product-1.jpg',
      'items/bellarom-chicoree-cafe/preview-three-quarter.png',
      'items/bellarom-chicoree-cafe/preview-front.png',
      'items/bellarom-chicoree-cafe/preview-back.png',
    ],
    tags: ['chicorée', 'café', 'bellarom', 'lidl', 'cuisine'],
    description: 'Préparation soluble chicorée et café Bellarom (Lidl), boîte cylindrique 62 tasses, Nutri-Score E.',
    notes: 'Modèle 3D GLB reconstitué dans Blender d’après la photo fournie (boîte jaune et marron à couvercle clipsable marron et socle métallique serti). Placée dans le cube Kallax de droite sous le four. Dimensions estimées.',
  },
  { id: 'cons-the',             name: 'Thé (boîte 25 sachets)',       brand: '',          category: 'consumable', qty: 1, dims: { w: 12, d: 8,  h: 10 }, frequency: 'mensuel',    stock: 1,  location: 'Placard cuisine', notes: 'Sachets' },
  {"id": "cons-cure-dents", "name": "Cure-dents polyester avec fil dentaire — lot de 800", "brand": "Temu", "category": "consumable", "qty": 1, "dims": {"w": 12.306, "d": 7.0, "h": 7.425}, "glbPath": "items/polyester-toothpicks/PolyesterToothpicks.glb", "photos": ["items/polyester-toothpicks/product-1.jpg", "items/polyester-toothpicks/product-2.jpg", "items/polyester-toothpicks/PolyesterToothpicks-three-quarter.png", "items/polyester-toothpicks/PolyesterToothpicks-front.png", "items/polyester-toothpicks/PolyesterToothpicks-back.png"], "url": "https://www.temu.com/fr/g-607656249023717.html", "frequency": "trimestriel", "stock": 1, "location": "Placard cuisine", "notes": "Remplace la fiche générique de cure-dents en bois. Lot annoncé de 800 bâtonnets avec manche antidérapant, fourche et fil dentaire. Aperçu : une boîte et un bâtonnet détaillé, dimensions estimées ; le lot entier n’est pas reproduit."},
  { id: 'cons-chewing-gum',     name: 'Chewing-gum',                 brand: '',          category: 'consumable', qty: 1, dims: { w: 6,  d: 3,  h: 9  }, frequency: 'hebdo',      stock: 1,  location: 'Placard cuisine', notes: 'Paquet' },
  { id: 'cons-tondeuse-philips', name: 'Tondeuse Philips blade',      brand: 'Philips',   category: 'consumable', qty: 1, dims: { w: 12, d: 8,  h: 5  }, frequency: 'annuel',     stock: 1,  location: 'SDB vasque',      notes: 'Tête de remplacement MG9558/15 Series 9000' },
  {
    id: 'cons-compote-pomme',
    name: 'Pomme sans sucres ajoutés — Vergers Gourmands (4 × 100 g)',
    brand: 'Vergers Gourmands',
    category: 'consumable',
    qty: 4,
    stock: 4,
    frequency: 'hebdo',
    price: '0,99',
    location: 'Kallax cuisine — case droite sous le four',
    dims: { w: 15, d: 15, h: 5.9 },
    url: 'https://fr.openfoodfacts.org/produit/20452056/pomme-sans-sucres-ajoutes-vergers-gourmands',
    glbPath: 'items/compote-vergers-gourmands/CompoteVergersGourmands.glb',
    photos: [
      'items/compote-vergers-gourmands/product-1.jpg',
      'items/compote-vergers-gourmands/preview-three-quarter.png',
      'items/compote-vergers-gourmands/preview-front.png',
      'items/compote-vergers-gourmands/preview-back.png',
    ],
    tags: ['compote', 'pomme', 'vergers gourmands', 'lidl', 'cuisine'],
    description: 'Purée de pommes sans sucres ajoutés Vergers Gourmands (Lidl), pack de 4 × 100 g, Nutri-Score A, Green-Score A, pommes origine France. Code-barres : 20452056.',
    notes: 'Modèle 3D GLB reconstitué dans Blender d’après la photo fournie (4 pots individuels dans leur étui cartonné). Placé dans le cube Kallax de droite sous le four, derrière les boîtes Bellarom. Dimensions estimées.',
  },
  {
    id: 'cons-cappuccino-choco',
    name: 'Bellarom Cappuccino goût chocolat 250 g',
    brand: 'Bellarom',
    category: 'consumable',
    qty: 1,
    stock: 1,
    frequency: 'mensuel',
    location: 'Kallax cuisine — case droite sous le four',
    dims: { w: 10.64, d: 10.64, h: 15.0 },
    url: 'https://meilleurgout.com/en/shop/bellarom-cappuccino-gout-chocolat-250gr-1434',
    glbPath: 'items/bellarom-cappuccino-chocolat/BellaromCappuccinoChocolat.glb',
    photos: [
      'items/bellarom-cappuccino-chocolat/product-1.jpg',
      'items/bellarom-cappuccino-chocolat/preview-three-quarter.png',
      'items/bellarom-cappuccino-chocolat/preview-front.png',
      'items/bellarom-cappuccino-chocolat/preview-back.png',
    ],
    tags: ['cappuccino', 'chocolat', 'bellarom', 'lidl', 'cuisine'],
    description: 'Cappuccino soluble Bellarom goût chocolat (Lidl), boîte de 250 g, recette gourmande et crémeuse, Nutri-Score D.',
    notes: 'Tarif relevé dans Chrome sur MeilleurGout : 24.000 DT (250 g). Modèle 3D GLB reconstitué dans Blender d’après la photo fournie (boîte dorée et rouge terracotta à couvercle clipsable assorti). Placé dans le cube Kallax de droite sous le four, à côté de la Chicorée Café. Dimensions estimées.',
  },
  { id: 'cons-okoia-k04017',    name: 'Nettoyant têtes de rasoirs K04017', brand: 'Okoia', category: 'consumable', qty: 2, dims: { w: 6,  d: 6,  h: 10 }, frequency: 'mensuel',    stock: 2,  location: 'SDB vasque',      notes: 'Spray nettoyant têtes rasoir électrique — Acheté le 14/02/2026' },
  {"id": "cons-w5-spray-javel-3en1", "name": "Spray nettoyant Javel W5, 1 L", "brand": "W5", "category": "consumable", "qty": 3, "stock": 3, "dims": {"w": 11, "d": 6.59, "h": 29.37}, "frequency": "trimestriel", "location": "Sous évier cuisine, SDB et GREJIG du placard SDB droit", "price": "1,16", "glbPath": "items/w5-bleach/W5Bleach.glb", "photos": ["items/w5-bleach/preview-three-quarter.png", "items/w5-bleach/preview-front.png", "items/w5-bleach/preview-back.png"], "notes": "Trois bouteilles. Étiquette W5 isolée/reconstituée par imagegen depuis la photo fournie, projetée sur le flacon existant. Troisième bouteille sur le GREJIG du placard SDB droit. Dimensions estimées."},
  {
    id: 'cons-doussy-adoucissant-floral-sense',
    name: 'Premium adoucissant Doussy — floral sense, 1 L (40 lavages)',
    brand: 'Doussy',
    category: 'consumable',
    qty: 1,
    stock: 1,
    frequency: 'mensuel',
    price: '2,79',
    location: 'Étagère du placard SDB',
    dims: { w: 11.46, d: 6.8, h: 25.5 },
    url: 'https://sortiment.lidl.ch/fr/catalog/product/view/_ignore_category/1/id/18952/s/premium-adoucissant-0224501/',
    glbPath: 'items/doussy-premium-adoucissant/DoussyAdoucissant.glb',
    photos: [
      'items/doussy-premium-adoucissant/product-1.jpg',
      'items/doussy-premium-adoucissant/product-2.jpg',
      'items/doussy-premium-adoucissant/product-3.jpg',
      'items/doussy-premium-adoucissant/preview-three-quarter.png',
      'items/doussy-premium-adoucissant/preview-front.png',
      'items/doussy-premium-adoucissant/preview-back.png',
    ],
    tags: ['adoucissant', 'lessive', 'lidl', 'doussy', 'buanderie'],
    description: 'Adoucissant concentré Doussy Premium Floral Sense (orchid, floral, freshness), flacon 1 L pour 40 lavages, fraîcheur annoncée jusqu’à 4 semaines. N° d’article Lidl Suisse : 224501.',
    notes: 'Prix relevé dans Chrome sur Lidl Suisse : 2,79 CHF les 1 L (n° d’article 224501). Modèle 3D GLB reconstitué dans Blender d’après l’image fournie (variante floral sense : flacon violet asymétrique, col lilas, bouchon couronne doré, étiquette avant projetée et dos assorti). Posé sur l’étagère du placard SDB à côté de la lessive Formil. Dimensions estimées pour 1 L.',
  },
  {
    id: 'cons-formil-lessive-linge-delicat',
    name: 'Lessive pour linge délicat Formil — couleur, 2,2 L (55 lavages)',
    brand: 'Formil',
    category: 'consumable',
    qty: 1,
    stock: 1,
    frequency: 'trimestriel',
    price: '2,59',
    location: 'Étagère du placard SDB',
    dims: { w: 14.8, d: 8.93, h: 29.5 },
    url: 'https://sortiment.lidl.ch/fr/catalog/product/view/id/18061/s/lessive-pour-linge-delicat-0217088/category/106/',
    glbPath: 'items/formil-lessive-linge-delicat/FormilLessive.glb',
    photos: [
      'items/formil-lessive-linge-delicat/product-1.jpg',
      'items/formil-lessive-linge-delicat/product-2.jpg',
      'items/formil-lessive-linge-delicat/preview-three-quarter.png',
      'items/formil-lessive-linge-delicat/preview-front.png',
      'items/formil-lessive-linge-delicat/preview-back.png',
    ],
    tags: ['lessive', 'linge délicat', 'lidl', 'formil', 'buanderie'],
    description: 'Lessive liquide Formil pour linge délicat de couleur (laine / couleur), active de 20 °C à 60 °C, bidon 2,2 L pour 55 lavages. N° d’article Lidl Suisse : 217088.',
    notes: 'Prix relevé dans Chrome sur Lidl Suisse : 2,59 CHF les 2,2 L (n° d’article 217088). Modèle 3D GLB reconstitué dans Blender d’après la fiche produit (bidon rouge à poignée ajourée ergonomique, côtes moulées à l’épaule, bouchon doseur blanc et étiquette frontale projetée). Posé sur l’étagère du placard SDB au bord avant droit. Dimensions estimées pour 2,2 L.',
  },
  {
    id: 'cons-bobines-essuie-mains', name: 'Bobines essuie-mains blanches pure ouate — 6 × 450 feuilles',
    brand: '', category: 'consumable', qty: 1, dims: { w: 0, d: 0, h: 0 },
    price: '19,99', url: 'https://www.amazon.fr/dp/B08962D4Z9',
    photos: ['items/cons-bobines-essuie-mains/bobines-essuie-mains.png'],
    description: 'Papier d’essuyage et essuie-mains blanc en pure ouate. Paquet de six bobines de 450 feuilles, soit 2 700 feuilles au total. Fabriqué en France et emballé en carton. Prix communiqué : 19,99 € le paquet ; prix unitaire affiché : 0,01 € par feuille (arrondi).',
    notes: 'Quantité comptée en paquets de 6 bobines. Dimensions non renseignées. ASIN : B08962D4Z9.',
  },

  {
    id: 'cons-fil-dentaire-500', name: 'Bâtonnets de fil dentaire — lot de 500',
    brand: '', category: 'consumable', qty: 1, dims: { w: 0, d: 0, h: 0 },
    url: 'https://www.temu.com/fr/g-606633241486900.html',
    photos: ['items/cons-fil-dentaire-500/fil-dentaire-500.jpg'],
    description: 'Lot de 500 bâtonnets porte-fil dentaire pour le nettoyage interdentaire et l’hygiène bucco-dentaire. Format portable.',
    notes: 'Quantité comptée en lots de 500. Dimensions et prix non renseignés. Référence Temu : 606633241486900.',
  },

  // ── SACS / BAGAGERIE ──────────────────────────────────────────────────────────
  { id: 'sac-banane-kalenji', name: 'Sac banane Kalenji Activ Mblty noir', brand: 'Kalenji', category: 'clothing', qty: 2, dims: { w: 28, d: 8, h: 14 }, notes: '5 L — 3 poches — porte-bouteille 75 cl — sangle stabilisatrice amovible — imperméable — Decathlon', photos: ['items/sac-banane-kalenji-activ-mblty-noir/sac-banane-kalenji-activ-mblty-noir-1.jpg', 'items/sac-banane-kalenji-activ-mblty-noir/sac-banane-kalenji-activ-mblty-noir-2.jpg', 'items/sac-banane-kalenji-activ-mblty-noir/sac-banane-kalenji-activ-mblty-noir-3.jpg', 'items/sac-banane-kalenji-activ-mblty-noir/sac-banane-kalenji-activ-mblty-noir-4.jpg', 'items/sac-banane-kalenji-activ-mblty-noir/sac-banane-kalenji-activ-mblty-noir-5.jpg', 'items/sac-banane-kalenji-activ-mblty-noir/sac-banane-kalenji-activ-mblty-noir-6.jpg'] },

  // ── PORTES ────────────────────────────────────────────────────────────────────
  { id: 'door-entry',       name: 'Porte d\'entrée',                brand: '',         category: 'doors',     qty: 1, dims: { w: 90,  d: 4,   h: 204 }, notes: 'Rouge, mur diagonal, poignée L + knob rouge' },
  { id: 'door-living',      name: 'Porte séjour',                   brand: '',         category: 'doors',     qty: 1, dims: { w: 83,  d: 4,   h: 204 }, notes: 'Blanche, mur D, poignée L double face' },
  { id: 'door-sdb',         name: 'Porte SDB',                      brand: '',         category: 'doors',     qty: 1, dims: { w: 4,   d: 83,  h: 204 }, notes: 'Blanche, mur couloir, poignée L double face' },
  { id: 'door-glass',       name: 'Porte-fenêtre',                  brand: '',         category: 'doors',     qty: 1, dims: { w: 160, d: 5,   h: 190 }, notes: 'Double battant PVC blanc, vitrage, volet roulant, seuil 20cm' },
  { id: 'door-frame',       name: 'Dormant de porte',               brand: 'Standard', category: 'doors',     qty: 1, dims: { w: 88,  d: 9.2, h: 205 }, notes: 'Dormant/huisserie standard pour mur de 7.2 cm d\'épaisseur. Largeur totale 9.2 cm, recouvrement de 1 cm des deux côtés avec lèvres symétriques (3 cm de hauteur). Passage utile de 83 cm avec butée de 1.8 cm.' },
  { id: 'door-entry-frame', name: "Dormant de porte d'entrée", brand: 'Sur mesure', category: 'doors', qty: 1, dims: { w: 95, d: 12, h: 205 }, notes: 'Même profil que le dormant standard, adapté au mur de 10 cm. Passage de 90 × 204 cm, lèvres symétriques et butée de 1.8 cm. Rouge côté couloir, blanc côté appartement.' },

];

INVENTORY.push({
  id: 'ulotte-bowl', name: 'Gamelle d’Ulotte', brand: 'Animal', category: 'decor', qty: 1,
  dims: { w: 20, d: 20, h: 6 },
  notes: 'Gamelle de repas d’Ulotte, dans le jardin du voisin Est.'
});





INVENTORY.push({
  id: 'black-hornet-drone',
  name: 'Black Hornet Nano Drone',
  brand: 'FLIR / Teledyne',
  category: 'robots',
  qty: 1,
  dims: { w: 12, d: 17, h: 4 },
  glbPath: 'items/black-hornet/black-hornet.glb',
  photos: ['items/black-hornet/presentation-1.jpg', 'items/black-hornet/presentation-2.jpg'],
  url: 'https://defense.flir.com/defense-products/black-hornet-3-prs/',
  notes: `Nano-drone Black Hornet autonome capable de survoler le jardin et toutes les pièces du studio.

Le Black Hornet (de type nano-drone à voilure tournante ressemblant à un mini-hélicoptère) présente plusieurs avantages tactiques majeurs par rapport à un quadcopter (drone multirotor classique).
Sources : https://www.ouest-france.fr/europe/ukraine/que-sont-les-black-hornet-ces-mini-drones-qui-tiennent-dans-la-main-et-que-lukraine-va-utiliser-4c994d4a-2df7-11ed-9660-f2bdd620667f ; https://defense-zone.com/blogs/news/systemes-drones-armee-de-terre

1. Discrétion et silence

• Signature sonore minimale : Contrairement aux quadcopters dont les multiples rotors génèrent un bourdonnement audible à distance, le Black Hornet est extrêmement silencieux et quasi indétectable en opération.
Source : https://defense-zone.com/blogs/news/systemes-drones-armee-de-terre
• Taille minuscule : Il mesure environ 16 cm de long et pèse à peine 33 grammes, ce qui le rend presque invisible dans le ciel ou en milieu urbain.
Sources : https://fr.finance.yahoo.com/actualites/d%C3%A9fense-qu-black-hornet-nano-151513678.html ; https://defense-zone.com/blogs/news/systemes-drones-armee-de-terre

2. Portabilité et déploiement rapide

• Format de poche : Il tient entièrement dans le creux de la main ou dans une petite sacoche ventrale d'unité de combat avec sa télécommande et son écran.
Sources : https://www.ouest-france.fr/europe/ukraine/que-sont-les-black-hornet-ces-mini-drones-qui-tiennent-dans-la-main-et-que-lukraine-va-utiliser-4c994d4a-2df7-11ed-9660-f2bdd620667f ; https://defense-zone.com/blogs/news/systemes-drones-armee-de-terre
• Mise en œuvre immédiate : Il est prêt à voler et lancé en moins de 20 à 30 secondes, un délai souvent plus court ou plus simple que la sortie, le déploiement et l'allumage d'un quadcopter standard.
Source : https://www.avianews.ch/post/nano-drones-black-hornet-pour-les-forces-terrestres

3. Résistance et environnement difficile

• Architecture aérodynamique d'hélicoptère : Sa conception avec rotor principal et rotor anticouple lui permet de tenir tête à des conditions de vent ou de turbulence particulières parfois complexes pour de très petits multirotors.
• Fonctionnement sans GPS : Il intègre des capacités avancées pour opérer même dans des environnements où le signal GNSS/GPS est brouillé ou refusé (souvent critique sur les théâtres militaires).
Source : https://www.avianews.ch/post/nano-drones-black-hornet-pour-les-forces-terrestres

4. Conçu pour le combat rapproché

• Imagerie thermique et de jour : Il embarque des micro-caméras performantes (jour et infrarouge/thermique) pour les levées de doute immédiates au niveau de la section ou du groupe de combat.
Sources : https://www.defense.gouv.fr/terre/nos-materiels/nos-equipements-terre/nos-drones-nos-robots-terrestres/black-hornet-3-bh3-drone-operationnel ; https://www.youtube.com/watch?v=gj6tXqaUw2Y ; https://defense-zone.com/blogs/news/systemes-drones-armee-de-terre
• Liaison cryptée sécurisée : Les flux vidéo et photo sont transmis directement à un petit écran porté par le soldat via une liaison radio résistante et chiffrée.
Source : https://defense-zone.com/blogs/news/systemes-drones-armee-de-terre

À l'inverse, un quadcopter classique offre généralement une plus grande modularité de charge utile (emport de plus gros capteurs ou de petits objets), des coûts d'acquisition sans comparaison (le Black Hornet se compte en dizaines de milliers d'euros) et une plus grande facilité de réparation ou de remplacement de pièces.
Source : https://www.capital.fr/economie-politique/defense-quest-ce-que-le-black-hornet-le-nano-drone-utilise-par-larmee-francaise-1514034`
});

INVENTORY.push({
  id: 'ring-drone-cam',
  name: 'Ring Drone Cam',
  brand: 'Ring Robotics',
  category: 'robots',
  qty: 1,
  dims: { w: 27.0, d: 23.35, h: 7.83 },
  glbPath: 'models/ring-drone-cam.glb',
  url: 'https://ring.com/products/drone-cam',
  notes: `Drone de sécurité intérieur autonome (165 g, 17,18 × 13,69 × 3,32 cm) avec 4 rotors carénés, caméra 2K 148° à double projecteur LED et base de charge à obturateur physique de confidentialité (27 × 23,35 × 7,83 cm). Placé dans le DRONA sur la Kallax NE.`
});

import { SIMS_LABELS } from '@features/scene/character/simsProfiles';
import { ALL_LARA_CHARACTERS, SIMS4_STANDARD, UNITREE_H2, findCharacter, isMakeHumanLaraId } from '@features/scene/characterConfig';
import { SIMS4_LARA_GLB_PATH, SIMS4_LARA_HEIGHT_CM } from '@features/sims4-comparison/sims4Lara';
import { SIMS4_LUCIA_GLB_PATH, SIMS4_LUCIA_HEIGHT_CM } from '@features/sims4-comparison/sims4Lucia';
import { SIMS4_MARISSA_GLB_PATH, SIMS4_MARISSA_HEIGHT_CM } from '@features/sims4-comparison/sims4Marissa';
import { SIMS4_EXTRA_PRESETS } from '@features/sims4-comparison/sims4Characters';
import { SIMS4_REAL_VARIANTS } from '@features/sims4-comparison/sims4Variants';

const simsNativeChar = findCharacter('native')!;
const simsMannequinChar = findCharacter('mannequin')!;

const LARA_NATIVE_LINKS = [
  { label: 'Lucia Styles (Hair & Makeup)', href: `${import.meta.env.BASE_URL}lucia-styles/` },
  { label: 'Lucia Clothes & Accessories', href: `${import.meta.env.BASE_URL}lucia-clothes/` },
  { label: 'Lara–Lucia Coiffures', href: `${import.meta.env.BASE_URL}lara-lucia-coiffure/` },
  { label: 'Lara–Lucia Styles', href: `${import.meta.env.BASE_URL}lara-lucia-styles/` },
];

const SIMS_CHARACTER_ITEMS: InventoryItem[] = [
  {
    id: 'simsa',
    name: SIMS_LABELS.simsa,
    brand: 'The Sims 4',
    category: 'characters',
    qty: 1,
    dims: { w: 50, d: 30, h: SIMS4_STANDARD.height },
    glbPath: SIMS4_REAL_VARIANTS[0].glbPath.replace(/^\//, ''),
    links: [{ label: 'Comparateur Sims 4', href: `${import.meta.env.BASE_URL}sims4-comparison.html` }],
    notes: 'Sim principal du foyer du Studio (modèle Sims 4 standard sur rig auRig, 184,3 cm).',
  },
  {
    id: 'lara-sim',
    name: SIMS_LABELS['lara-sim'],
    brand: 'The Sims 4',
    category: 'characters',
    qty: 1,
    dims: { w: 45, d: 25, h: SIMS4_LARA_HEIGHT_CM },
    glbPath: SIMS4_LARA_GLB_PATH.replace(/^\//, ''),
    links: [
      { label: 'Lara–Lucia Styles', href: `${import.meta.env.BASE_URL}lara-lucia-styles/` },
      { label: 'Comparateur Sims 4', href: `${import.meta.env.BASE_URL}sims4-comparison.html` },
    ],
    notes: 'Sim Lara Croft du foyer du Studio (tenue et tresse CAS, rig auRig Sims 4, 173,4 cm).',
  },
  {
    id: 'sims-native',
    name: SIMS_LABELS['sims-native'],
    brand: 'Lara Croft Style',
    category: 'characters',
    qty: 1,
    dims: { w: 45, d: 25, h: simsNativeChar.height },
    glbPath: simsNativeChar.path,
    referenceSheet: 'references/xray/lara-native-xray.png',
    photos: [
      ...['anterior', 'lateral', 'posterior', 'dorsal'].map(view => `references/xray/lara-native-${view}.png`),
      'references/xray/lara-native-anatomical-xray.png',
    ],
    links: LARA_NATIVE_LINKS,
    notes: 'Lara Native liée au rig auRig (Sims 4) dans le foyer du Studio (173,4 cm).',
  },
  {
    id: 'sims-mannequin',
    name: SIMS_LABELS['sims-mannequin'],
    brand: 'The Sims 4',
    category: 'characters',
    qty: 1,
    dims: { w: 50, d: 30, h: simsMannequinChar.height },
    glbPath: simsMannequinChar.path,
    photos: ['characters/mannequin/mannequin_3d_preview.png'],
    notes: 'Mannequin du Studio lié au rig auRig (Sims 4) dans le foyer du Studio (181 cm).',
  },
  {
    id: 'lucia-sim',
    name: 'Lucia Sim',
    brand: 'The Sims 4',
    category: 'characters',
    qty: 1,
    dims: { w: 45, d: 25, h: SIMS4_LUCIA_HEIGHT_CM },
    glbPath: SIMS4_LUCIA_GLB_PATH.replace(/^\//, ''),
    links: [
      { label: 'Lara–Lucia Styles', href: `${import.meta.env.BASE_URL}lara-lucia-styles/` },
      { label: 'Comparateur Sims 4', href: `${import.meta.env.BASE_URL}sims4-comparison.html` },
    ],
    notes: 'Sim Lucia Caminos (tenue inspirée de GTA VI, rig auRig Sims 4, 170 cm).',
  },
  {
    id: 'marissa-sim',
    name: 'Marissa Sim',
    brand: 'The Sims 4',
    category: 'characters',
    qty: 1,
    dims: { w: 45, d: 25, h: SIMS4_MARISSA_HEIGHT_CM },
    glbPath: SIMS4_MARISSA_GLB_PATH.replace(/^\//, ''),
    links: [
      { label: 'Create Sims’ Styles', href: `${import.meta.env.BASE_URL}create-sims-styles.html?actor=marissa` },
      { label: 'Comparateur Sims 4', href: `${import.meta.env.BASE_URL}sims4-comparison.html` },
    ],
    notes: 'Marissa recréée en Sims 4 (cheveux châtain clair, piercings, tatouages, rig auRig, 173.4 cm).',
  },
  ...(Object.entries(SIMS4_EXTRA_PRESETS) as [keyof typeof SIMS4_EXTRA_PRESETS, typeof SIMS4_EXTRA_PRESETS[keyof typeof SIMS4_EXTRA_PRESETS]][]).map(([id, preset]) => ({
    id: `${id}-sim`,
    name: preset.label,
    brand: 'The Sims 4',
    category: 'characters' as const,
    qty: 1,
    dims: { w: 45, d: 25, h: preset.height },
    glbPath: preset.glbPath.replace(/^\//, ''),
    links: [
      { label: 'Create Sims’ Styles', href: `${import.meta.env.BASE_URL}create-sims-styles.html?actor=${id}` },
      { label: 'Comparateur Sims 4', href: `${import.meta.env.BASE_URL}sims4-comparison.html` },
    ],
    notes: `${preset.label} recréée en Sims 4 (${preset.details}, rig auRig, ${preset.height} cm).`,
  })),
  ...SIMS4_REAL_VARIANTS.slice(1).map(variant => ({
    id: `sims4-${variant.id}`,
    name: variant.title,
    brand: 'The Sims 4',
    category: 'characters',
    qty: 1,
    dims: { w: 50, d: 30, h: Math.round(SIMS4_STANDARD.height * variant.heightRatio * 10) / 10 },
    glbPath: variant.glbPath.replace(/^\//, ''),
    links: [{ label: 'Comparateur Sims 4', href: `${import.meta.env.BASE_URL}sims4-comparison.html` }],
    notes: `Variante morphologique Sims 4 (${variant.badge}) sur rig auRig.`,
  })),
  ...ALL_LARA_CHARACTERS.filter(char => char.id !== 'native').map(char => {
    const makeHuman = isMakeHumanLaraId(char.id);
    return {
      id: `sims-${char.id}`,
      name: `${char.name} auRig`,
      brand: makeHuman ? 'MakeHuman' : 'Lara Croft Style',
      category: 'characters',
      qty: 1,
      dims: { w: 45, d: 25, h: char.height },
      glbPath: char.path,
      ...(makeHuman ? { photos: [char.path.replace(/\.glb$/, '_3d_preview.png')] } : {}),
      notes: makeHuman
        ? `Mannequin MakeHuman ${char.name} lié au rig auRig (Sims 4, ${char.height} cm).`
        : `Variante Lara (${char.name}) liée au rig auRig (Sims 4, ${char.height} cm).`,
    };
  }),
];

for (const sim of SIMS_CHARACTER_ITEMS) {
  if (!INVENTORY.some(item => item.id === sim.id)) {
    INVENTORY.push(sim);
  }
}

INVENTORY.push({
  id: UNITREE_H2.id,
  name: UNITREE_H2.name,
  brand: 'Unitree Robotics',
  category: 'robots',
  qty: 1,
  dims: { w: 44.66, d: 56.07, h: UNITREE_H2.height },
  glbPath: UNITREE_H2.path,
  photos: ['items/unitree-h2/presentation-1.jpg', 'items/unitree-h2/presentation-2.jpg'],
  url: 'https://www.unitree.com/H2/',
  notes: 'Maillages et 31 articulations officiels BSD-3-Clause. Pièces rigides entraînées autour des axes moteurs, dans leurs limites URDF. Marche classique adaptée aux moteurs. Dimensions en posture neutre.',
});

INVENTORY.push({
  id: 'unitree-g1',
  name: 'Unitree G1 — robot humanoïde',
  brand: 'Unitree Robotics',
  category: 'robots',
  qty: 1,
  dims: { w: 37.14, d: 45.22, h: 132.28 },
  glbPath: 'items/unitree-g1/unitree-g1.glb',
  photos: ['items/unitree-g1/presentation-1.jpg', 'items/unitree-g1/presentation-2.jpg'],
  url: 'https://www.unitree.com/g1',
  description: 'Humanoïde G1 rouge à 29 degrés de liberté. Maillages et articulations officiels Unitree.',
  notes: 'Animations créées pour le projet : repos, marche, coucou, révérence et danse. Version rev_1_0. Dimensions en posture neutre. Maillages sous licence BSD-3-Clause.',
});

INVENTORY.push({
  id: 'unitree-go2',
  name: 'Unitree Go2 — quadrupède bionique',
  brand: 'Unitree Robotics',
  category: 'robots',
  qty: 1,
  dims: { w: 32.4, d: 73.21, h: 38.83 },
  glbPath: 'items/unitree-go2/unitree-go2.glb',
  photos: ['items/unitree-go2/presentation-1.jpg', 'items/unitree-go2/presentation-2.jpg'],
  url: 'https://www.unitree.com/go2',
  description: 'Quadrupède bionique Go2 rouge à 12 degrés de liberté. Maillages et articulations officiels Unitree.',
  notes: 'Animations créées pour le projet : repos, trot, patte, étirement et danse. Posture de référence home du modèle MuJoCo officiel. Maillages sous licence BSD-3-Clause.',
});

INVENTORY.push({
  id: 'unitree-as2w',
  name: 'Unitree As2-W — quadrupède à roues',
  brand: 'Unitree Robotics',
  category: 'robots',
  qty: 1,
  dims: { w: 49.18, d: 76.24, h: 51.94 },
  glbPath: 'items/unitree-as2w/unitree-as2w.glb',
  photos: ['items/unitree-as2w/presentation-1.jpg', 'items/unitree-as2w/presentation-2.jpg'],
  url: 'https://www.unitree.com/As2-W/',
  description: 'As2-W rouge : 12 articulations de jambes et quatre roues motorisées. Maillages, pivots et axes du modèle officiel Unitree.',
  notes: 'Animations visuelles créées pour le projet : repos, roulage, accroupissement, révérence et danse. Roues synchronisées avec la distance parcourue et les virages. Licence BSD-3-Clause.',
});

INVENTORY.push({
  id: 'jumper-robot',
  name: 'Jumper — robot crabe',
  brand: 'KingKong Robotics',
  category: 'robots',
  qty: 1,
  dims: { w: 41.53, d: 36.85, h: 17.84 },
  glbPath: 'items/jumper/jumper.glb',
  photos: ['items/jumper/presentation-2.webp', 'items/jumper/presentation-1.webp'],
  url: 'https://kingkong.tech/jumper',
  description: 'Robot crabe à 22 degrés de liberté. Assemblage 3D officiel, carrosserie rouge assortie au Unitree Go2.',
  notes: 'Animations : repos, marche et virages recréés ; salut, révérence, patte, salut militaire et danse officiels. Dimensions mesurées en position debout. Modèle sous licence Apache-2.0.',
});

INVENTORY.push({
  id: 'microduck',
  name: 'Microduck — robot canard',
  brand: 'Pollen Robotics',
  category: 'robots',
  qty: 1,
  dims: { w: 14.36, d: 12.27, h: 27.45 },
  glbPath: 'models/microduck.glb',
  photos: ['items/microduck/presentation-closeup.webp', 'items/microduck/presentation-desk.webp', 'items/microduck/presentation-kickabout.webp', 'items/microduck/presentation-walkabout.webp'],
  url: 'https://pollen-robotics.com/microduck/',
  description: 'Petit robot bipède Pollen Robotics, personnalisé en rouge avec pièces métalliques et noires conservées.',
  notes: 'Maillages Pollen Robotics (CC BY-NC-SA 4.0), assemblage initial Gemini. Repos, marche, assise/relevé et saisie au sol extraits des politiques officielles dans MuJoCo CPU ; coin-coin visuel recréé (sans son). Photos officielles : coloris du fabricant. Patrouille autonome dans le jardin. Dimensions du modèle debout.',
});

INVENTORY.push({
  id: 'raph-rover',
  name: 'Raph Rover — robot mobile',
  brand: 'Fictionlab',
  category: 'robots',
  qty: 1,
  dims: { w: 47.61, d: 56.8, h: 28.84 },
  glbPath: 'items/raph-rover/raph-rover.glb',
  photos: ['items/raph-rover/presentation-1.webp', 'items/raph-rover/presentation-2.webp'],
  url: 'https://fictionlab.pl/raph-rover/',
  description: 'Plateforme robotique mobile à quatre roues et direction arrière indépendante. Carrosserie personnalisée en rouge.',
  notes: 'Maillages officiels raph_common (MIT), carrosserie rouge. Animations visuelles : repos, roulage, virages, balayage de direction et danse des roues. Quatre roues synchronisées avec les déplacements et deux articulations de direction arrière. Patrouille autonome dans le jardin. Dimensions du modèle de simulation, antennes comprises.',
});

INVENTORY.push({
  id: 'syck-rc003a',
  name: 'RICE COOKER AND SUSHI SET',
  brand: 'Senya',
  category: 'kitchen',
  qty: 1,
  dims: { w: 20, d: 18, h: 21 },
  glbPath: 'items/syck-rc003a/syck-rc003a.glb',
  photos: ['items/syck-rc003a/preview.png', 'items/syck-rc003a/set.png', 'items/syck-rc003a/open.png', 'items/syck-rc003a/parts.png'],
  url: 'https://senya.fr',
  price: '39,99',
  notes: 'Référence : SYCK-RC003/A. Cuiseur à riz électrique compact avec poignée de transport, cuve antiadhésive 1 L et accessoires à sushi.',
});

export interface WigItem {
  id: string;
  name: string;
  glbPath?: string;
  photos?: string[];
}

export const WIGS_ITEMS: WigItem[] = [
  { id: 'hair_lara_native', name: "Coupe Native (Lara Croft)", glbPath: 'characters/wigs/lara_native_hair.glb', photos: ['characters/wigs/previews/lara_native_hair.png'] },
  { id: 'hair_100', name: "Coupe #1 (Bob)", glbPath: 'characters/wigs/wig_100.glb', photos: ['characters/wigs/previews/wig_100.png'] },
  { id: 'hair_101', name: "Coupe #2 (Queue H.)", glbPath: 'characters/wigs/wig_101.glb', photos: ['characters/wigs/previews/wig_101.png'] },
  { id: 'hair_102', name: "Coupe #3 (Pixie)", glbPath: 'characters/wigs/wig_102.glb', photos: ['characters/wigs/previews/wig_102.png'] },
  { id: 'hair_103', name: "Coupe #4 (Wolf)", glbPath: 'characters/wigs/wig_103.glb', photos: ['characters/wigs/previews/wig_103.png'] },
  { id: 'hair_104', name: "Coupe #5 (Frange)", glbPath: 'characters/wigs/wig_104.glb', photos: ['characters/wigs/previews/wig_104.png'] },
  { id: 'hair_105', name: "Coupe #6 (Queue TT H.)", glbPath: 'characters/wigs/wig_105.glb', photos: ['characters/wigs/previews/wig_105.png'] },
  { id: 'hair_106', name: "Coupe #7 (Bob Frange)", glbPath: 'characters/wigs/wig_106.glb', photos: ['characters/wigs/previews/wig_106.png'] },
  { id: 'hair_107', name: "Coupe #8 (Couettes)", glbPath: 'characters/wigs/wig_107.glb', photos: ['characters/wigs/previews/wig_107.png'] },
  { id: 'hair_108', name: "Coupe #9 (Hérissée)", glbPath: 'characters/wigs/wig_108.glb', photos: ['characters/wigs/previews/wig_108.png'] },
  { id: 'hair_109', name: "Coupe #10 (Wavy Lob)", glbPath: 'characters/wigs/wig_109.glb', photos: ['characters/wigs/previews/wig_109.png'] },
  { id: 'hair_110', name: "Coupe #11 (Hime)", glbPath: 'characters/wigs/wig_110.glb', photos: ['characters/wigs/previews/wig_110.png'] },
  { id: 'hair_111', name: "Coupe #12 (Mi-tresse)", glbPath: 'characters/wigs/wig_111.glb', photos: ['characters/wigs/previews/wig_111.png'] },
  { id: 'hair_112', name: "Coupe #13 (Chignon)", glbPath: 'characters/wigs/wig_112.glb', photos: ['characters/wigs/previews/wig_112.png'] },
  { id: 'hair_zepeto', name: "Coupe #14 (Zepeto, zHairezt)", glbPath: 'characters/wigs/zepeto_hair.glb', photos: ['characters/wigs/previews/zepeto_hair.png'] },
  // { id: 'hair_pigtails', name: "Coupe #15 (Longues Couettes Blanches, zHairezt)", glbPath: 'characters/wigs/white_long_pigtails.glb', photos: ['characters/wigs/previews/white_long_pigtails.png'] },
  { id: 'hair_buns', name: "Coupe #16 (Longs Chignons Buns, zHairezt)", glbPath: 'characters/wigs/long_hair_with_buns.glb', photos: ['characters/wigs/previews/long_hair_with_buns.png'] },
  { id: 'hair_short_layers', name: "Coupe #17 (Courte Dégradée, zHairezt)", glbPath: 'characters/wigs/short_hair_cut_in_layers.glb', photos: ['characters/wigs/previews/short_hair_cut_in_layers.png'] },
  { id: 'hair_nmixx_hat_braids', name: "Coupe #18 (NMIXX Bonnet & Tresses, zHairezt)", glbPath: 'characters/wigs/nmixx_long_hair_with_hat_and_braids.glb', photos: ['characters/wigs/previews/nmixx_long_hair_with_hat_and_braids.png'] },
  // { id: 'hair_very_long', name: "Coupe #19 (Très Longue, zHairezt)", glbPath: 'characters/wigs/very_long_hair.glb', photos: ['characters/wigs/previews/very_long_hair.png'] },
  { id: 'hair_two_braids_bangs', name: "Coupe #20 (Deux Tresses Frange, zHairezt)", glbPath: 'characters/wigs/two_braids_with_bangs.glb', photos: ['characters/wigs/previews/two_braids_with_bangs.png'] },
  { id: 'hair_aespa_short', name: "Coupe #21 (Aespa Courte, zHairezt)", glbPath: 'characters/wigs/aespa_short_hair.glb', photos: ['characters/wigs/previews/aespa_short_hair.png'] },
  // { id: 'hair_wavy_ponytail', name: "Coupe #22 (Queue de Cheval Ondulée, zHairezt)", glbPath: 'characters/wigs/wavy_white_ponytail.glb', photos: ['characters/wigs/previews/wavy_white_ponytail.png'] },
  { id: 'hair_nimxx_short', name: "Coupe #23 (NIMXX Courte V1, zHairezt)", glbPath: 'characters/wigs/nimxx_short_hair.glb', photos: ['characters/wigs/previews/nimxx_short_hair.png'] },
  { id: 'hair_short_combed', name: "Coupe #24 (Courte Plaquée Arrière, zHairezt)", glbPath: 'characters/wigs/short_hair_combed_back.glb', photos: ['characters/wigs/previews/short_hair_combed_back.png'] },
  { id: 'hair_low_bun', name: "Coupe #25 (Chignon Bas Frange, zHairezt)", glbPath: 'characters/wigs/low_bun_with_bangs.glb', photos: ['characters/wigs/previews/low_bun_with_bangs.png'] },
  { id: 'hair_high_bun', name: "Coupe #26 (Chignon Haut Frange, zHairezt)", glbPath: 'characters/wigs/high_bun_with_bangs.glb', photos: ['characters/wigs/previews/high_bun_with_bangs.png'] },
  { id: 'hair_high_ponytail', name: "Coupe #27 (Petite Queue de Cheval Haute, zHairezt)", glbPath: 'characters/wigs/high_short_ponytail.glb', photos: ['characters/wigs/previews/high_short_ponytail.png'] },
  { id: 'hair_nmixx_short', name: "Coupe #28 (NMIXX Courte V2, zHairezt)", glbPath: 'characters/wigs/nmixx_short_hair.glb', photos: ['characters/wigs/previews/nmixx_short_hair.png'] },
  { id: 'hair_long_braids', name: "Coupe #29 (Longues Tresses Frange, zHairezt)", glbPath: 'characters/wigs/long_braids_with_bangs.glb', photos: ['characters/wigs/previews/long_braids_with_bangs.png'] },
  { id: 'hair_nmixx_16', name: "Coupe #30 (NMIXX #16, zHairezt)", glbPath: 'characters/wigs/nmixx_hair_n16.glb', photos: ['characters/wigs/previews/nmixx_hair_n16.png'] },
  { id: 'hair_zepeto_nmixx', name: "Coupe #31 (Zepeto NMIXX, zHairezt)", glbPath: 'characters/wigs/zepeto_nmixx_hair.glb', photos: ['characters/wigs/previews/zepeto_nmixx_hair.png'] },
  { id: 'hair_bob_buns', name: "Coupe #32 (Carré Bob Buns, zHairezt)", glbPath: 'characters/wigs/bob_haircut_with_buns.glb', photos: ['characters/wigs/previews/bob_haircut_with_buns.png'] },
  { id: 'hair_wavy_ponytails', name: "Coupe #33 (Longues Couettes Ondulées Blanches, zHairezt)", glbPath: 'characters/wigs/white_long_wavy_ponytails.glb', photos: ['characters/wigs/previews/white_long_wavy_ponytails.png'] },
  { id: 'hair_two_long_ponytails', name: "Coupe #34 (Deux Longues Couettes, zHairezt)", glbPath: 'characters/wigs/two_long_ponytails.glb', photos: ['characters/wigs/previews/two_long_ponytails.png'] },
  { id: 'hair_cyber_two_long_ponytails', name: "Coupe #35 (Cyber Deux Longues Couettes, zHairezt)", glbPath: 'characters/wigs/cyber_two_long_ponytails.glb', photos: ['characters/wigs/previews/cyber_two_long_ponytails.png'] },
  { id: 'hair_white_hair_with_bun', name: "Coupe #36 (Cheveux Blancs avec Chignon, zHairezt)", glbPath: 'characters/wigs/white_hair_with_bun.glb', photos: ['characters/wigs/previews/white_hair_with_bun.png'] },
  { id: 'hair_short_hair', name: "Coupe #37 (Cheveux Courts, zHairezt)", glbPath: 'characters/wigs/short_hair.glb', photos: ['characters/wigs/previews/short_hair.png'] },
  { id: 'hair_white_ponytail', name: "Coupe #38 (Queue de Cheval Blanche, zHairezt)", glbPath: 'characters/wigs/white_ponytail.glb', photos: ['characters/wigs/previews/white_ponytail.png'] },
  { id: 'hair_nmixx_hair_with_bangs', name: "Coupe #39 (NMIXX avec Frange, zHairezt)", glbPath: 'characters/wigs/nmixx_hair_with_bangs.glb', photos: ['characters/wigs/previews/nmixx_hair_with_bangs.png'] },
  // { id: 'hair_two_white_ponytails', name: "Coupe #40 (Deux Queues de Cheval Blanches, zHairezt)", glbPath: 'characters/wigs/two_white_ponytails.glb', photos: ['characters/wigs/previews/two_white_ponytails.png'] },
  { id: 'hair_wolf_haircut', name: "Coupe #41 (Coupe Wolf, zHairezt)", glbPath: 'characters/wigs/wolf_haircut.glb', photos: ['characters/wigs/previews/wolf_haircut.png'] },
  { id: 'hair_white_bob_hairct', name: "Coupe #42 (Carré Bob Blanc, zHairezt)", glbPath: 'characters/wigs/white_bob_hairct.glb', photos: ['characters/wigs/previews/white_bob_hairct.png'] },
  { id: 'hair_scbe_hair_combed_to_one_side', name: "Coupe #43 (Cheveux Plaqués sur le Côté, zHairezt)", glbPath: 'characters/wigs/scbe_hair_combed_to_one_side.glb', photos: ['characters/wigs/previews/scbe_hair_combed_to_one_side.png'] },
  { id: 'hair_wavy_wet_white_hair', name: "Coupe #44 (Cheveux Blancs Ondulés Mouillés, zHairezt)", glbPath: 'characters/wigs/wavy_wet_white_hair.glb', photos: ['characters/wigs/previews/wavy_wet_white_hair.png'] },
  { id: 'hair_nyyd_wavy_hair', name: "Coupe #45 (NYYD Ondulés, zHairezt)", glbPath: 'characters/wigs/nyyd_wavy_hair.glb', photos: ['characters/wigs/previews/nyyd_wavy_hair.png'] },
  { id: 'hair_short_wavy_hair_with_bangs', name: "Coupe #46 (Courts Ondulés avec Frange, zHairezt)", glbPath: 'characters/wigs/short_wavy_hair_with_bangs.glb', photos: ['characters/wigs/previews/short_wavy_hair_with_bangs.png'] },
  { id: 'hair_nmixxhair_whith_bangs', name: "Coupe #47 (NMIXX Frange V2, zHairezt)", glbPath: 'characters/wigs/nmixxhair_whith_bangs.glb', photos: ['characters/wigs/previews/nmixxhair_whith_bangs.png'] },
  { id: 'hair_long_hair_styled_to_the_sides', name: "Coupe #48 (Longs Stylisés sur les Côtés, zHairezt)", glbPath: 'characters/wigs/long_hair_styled_to_the_sides.glb', photos: ['characters/wigs/previews/long_hair_styled_to_the_sides.png'] },
  { id: 'hair_wavy_long_hair_with_bangs', name: "Coupe #49 (Longs Ondulés Frange, zHairezt)", glbPath: 'characters/wigs/wavy_long_hair_with_bangs.glb', photos: ['characters/wigs/previews/wavy_long_hair_with_bangs.png'] },
  { id: 'hair_wavy_white_hair_to_one_side', name: "Coupe #50 (Ondulés Blancs sur le Côté, zHairezt)", glbPath: 'characters/wigs/wavy_white_hair_to_one_side.glb', photos: ['characters/wigs/previews/wavy_white_hair_to_one_side.png'] },
  { id: 'hair_high_white_bunponytail', name: "Coupe #51 (Chignon/Queue Haut Blanc, zHairezt)", glbPath: 'characters/wigs/high_white_bunponytail.glb', photos: ['characters/wigs/previews/high_white_bunponytail.png'] },
  { id: 'hair_white_hair_arraged_to_one_side', name: "Coupe #52 (Cheveux Blancs Arrangés sur un Côté, zHairezt)", glbPath: 'characters/wigs/white_hair_arraged_to_one_side.glb', photos: ['characters/wigs/previews/white_hair_arraged_to_one_side.png'] },
  // { id: 'hair_black_long_hair', name: "Coupe #53 (Longs Cheveux Noirs, zHairezt)", glbPath: 'characters/wigs/black_long_hair.glb', photos: ['characters/wigs/previews/black_long_hair.png'] },
  // { id: 'hair_blonde_ponytail_with_bangs', name: "Coupe #54 (Queue de Cheval Blonde Frange, zHairezt)", glbPath: 'characters/wigs/blonde_ponytail_with_bangs.glb', photos: ['characters/wigs/previews/blonde_ponytail_with_bangs.png'] },
  { id: 'hair_bratz_curly_hair', name: "Coupe #55 (Bratz Bouclée, zHairezt)", glbPath: 'characters/wigs/bratz_curly_hair.glb', photos: ['characters/wigs/previews/bratz_curly_hair.png'] },
  { id: 'hair_bratz_long_hair', name: "Coupe #56 (Bratz Longue, zHairezt)", glbPath: 'characters/wigs/bratz_long_hair.glb', photos: ['characters/wigs/previews/bratz_long_hair.png'] },
  // { id: 'hair_chinook_wind_ponytail', name: "Coupe #57 (Chinook Queue de Cheval, zHairezt)", glbPath: 'characters/wigs/chinook_wind_ponytail.glb', photos: ['characters/wigs/previews/chinook_wind_ponytail.png'] },
  // { id: 'hair_hair_bitten', name: "Coupe #58 (Bitten, zHairezt)", glbPath: 'characters/wigs/hair_bitten.glb', photos: ['characters/wigs/previews/hair_bitten.png'] },
  { id: 'hair_kcon_long_hair', name: "Coupe #59 (KCON Longue, zHairezt)", glbPath: 'characters/wigs/kcon_long_hair.glb', photos: ['characters/wigs/previews/kcon_long_hair.png'] },
  // { id: 'hair_long_down_ponytail', name: "Coupe #60 (Longue Queue de Cheval Basse, zHairezt)", glbPath: 'characters/wigs/long_down_ponytail.glb', photos: ['characters/wigs/previews/long_down_ponytail.png'] },
  // { id: 'hair_long_hair_cut_in_layers', name: "Coupe #61 (Longue Dégradée, zHairezt)", glbPath: 'characters/wigs/long_hair_cut_in_layers.glb', photos: ['characters/wigs/previews/long_hair_cut_in_layers.png'] },
  { id: 'hair_long_hair_with_bow', name: "Coupe #62 (Longue avec Nœud, zHairezt)", glbPath: 'characters/wigs/long_hair_with_bow.glb', photos: ['characters/wigs/previews/long_hair_with_bow.png'] },
  // { id: 'hair_medium_short_hair_combed_to_the_sides', name: "Coupe #63 (Mi-Courte sur les Côtés, zHairezt)", glbPath: 'characters/wigs/medium_short_hair_combed_to_the_sides.glb', photos: ['characters/wigs/previews/medium_short_hair_combed_to_the_sides.png'] },
  { id: 'hair_nmixx_white_hair', name: "Coupe #64 (NMIXX Blanche, zHairezt)", glbPath: 'characters/wigs/nmixx_white_hair.glb', photos: ['characters/wigs/previews/nmixx_white_hair.png'] },
  { id: 'hair_nmixx_white_longshort_hair', name: "Coupe #65 (NMIXX Blanche Long/Court, zHairezt)", glbPath: 'characters/wigs/nmixx_white_longshort_hair.glb', photos: ['characters/wigs/previews/nmixx_white_longshort_hair.png'] },
  // { id: 'hair_noicepotatonp_osanahair', name: "Coupe #66 (Osana, zHairezt)", glbPath: 'characters/wigs/noicepotatonp_osanahair.glb', photos: ['characters/wigs/previews/noicepotatonp_osanahair.png'] },
  { id: 'hair_side_swept_curls', name: "Coupe #67 (Boucles Balayées sur le Côté, zHairezt)", glbPath: 'characters/wigs/side_swept_curls.glb', photos: ['characters/wigs/previews/side_swept_curls.png'] },
  { id: 'hair_straight_long_white_hair', name: "Coupe #68 (Longs Cheveux Lisses Blancs, zHairezt)", glbPath: 'characters/wigs/straight_long_white_hair.glb', photos: ['characters/wigs/previews/straight_long_white_hair.png'] },
  { id: 'hair_two_braids_with_red_ties', name: "Coupe #69 (Deux Tresses Attaches Rouges, zHairezt)", glbPath: 'characters/wigs/two_braids_with_red_ties.glb', photos: ['characters/wigs/previews/two_braids_with_red_ties.png'] },
  { id: 'hair_vcha_long_white_hair', name: "Coupe #70 (VCHA Longue Blanche, zHairezt)", glbPath: 'characters/wigs/vcha_long_white_hair.glb', photos: ['characters/wigs/previews/vcha_long_white_hair.png'] },
  { id: 'hair_wavy_hair_arranged_to_one_side', name: "Coupe #71 (Ondulés sur un Côté, zHairezt)", glbPath: 'characters/wigs/wavy_hair_arranged_to_one_side.glb', photos: ['characters/wigs/previews/wavy_hair_arranged_to_one_side.png'] },
  { id: 'hair_wavy_hair_with_bangs_02', name: "Coupe #72 (Ondulés Frange V2, zHairezt)", glbPath: 'characters/wigs/wavy_hair_with_bangs_02.glb', photos: ['characters/wigs/previews/wavy_hair_with_bangs_02.png'] },
  { id: 'hair_white_long_wavy_hair', name: "Coupe #73 (Longs Blancs Ondulés, zHairezt)", glbPath: 'characters/wigs/white_long_wavy_hair.glb', photos: ['characters/wigs/previews/white_long_wavy_hair.png'] },
  { id: 'hair_side_swept_bob_haircut', name: "Coupe #74 (Carré Bob Balayé, zHairezt)", glbPath: 'characters/wigs/side_swept_bob_haircut.glb', photos: ['characters/wigs/previews/side_swept_bob_haircut.png'] }
];

export const RIGGED_WIGS_PATHS: Record<string, string> = {};
WIGS_ITEMS.filter(w => !!w.glbPath).forEach(w => {
  RIGGED_WIGS_PATHS[w.id] = w.glbPath!;
  RIGGED_WIGS_PATHS[w.id.replace(/^hair_/, '')] = w.glbPath!;
});

export type WigSourceId = 'hair_pack' | 'zhairezt';

export const WIG_SOURCES: { id: WigSourceId; label: string }[] = [
  { id: 'hair_pack', label: 'Hair Pack Part 2' },
  { id: 'zhairezt',  label: 'zHairezt' },
];

export function getWigSource(wigOrItem: { id: string; name: string }): WigSourceId {
  return wigOrItem.name.includes('zHairezt') ? 'zhairezt' : 'hair_pack';
}

WIGS_ITEMS.forEach(wig => {
  if (!INVENTORY.some((item: InventoryItem) => item.id === wig.id)) {
    const sourceId = getWigSource(wig);
    const sourceLabel = WIG_SOURCES.find(s => s.id === sourceId)?.label ?? 'Custom';
    INVENTORY.push({
      id: wig.id,
      name: wig.name,
      brand: sourceLabel,
      category: 'wigs',
      qty: 1,
      dims: { w: 25, d: 25, h: 25 },
      glbPath: wig.glbPath || 'characters/wigs/hair_pack_part_2.glb',
      photos: (wig as any).photos || (wig.glbPath ? [`characters/wigs/previews/${wig.glbPath.split('/').pop()?.replace('.glb', '')}.png`] : ['characters/wigs/previews/hair_pack_part_2.png']),
      notes: `Perruque 3D (${sourceLabel}): ${wig.name}.`
    });
  }
});

export const STORAGE_SPACES: StorageSpace[] = [
  { id: 'kallax-ne-stack', name: 'Kallax NE',       dims: { w: 75.5, d: 39, h: 222 }, notes: 'Coin mur C+B — 2×1 bas + 2×2 haut empilés, 6 Drona + 1 dessus' },
  { id: 'kallax-se-stack', name: 'Kallax SE',       dims: { w: 75.5, d: 39, h: 151 }, notes: 'Mur B sud — 2× (2×1 pivoté), 4 Drona + meuble en T dessus' },
  { id: 'kallax-nw-stack', name: 'Kallax NW',       dims: { w: 75.5, d: 39, h: 227 }, notes: 'Coin mur A+C — tour 2×1 + 1×1 + 1×1 pivotés, 4 Drona' },
  { id: 'kallax-sw-stack', name: 'Kallax cuisine',  dims: { w: 75.5, d: 39, h: 371 }, notes: 'Niche mur D — 2×2 + 2×2 + 2×1 empilés, 4 Drona dans le bas' },
  { id: 'mackapar-stack',  name: 'Mackapär',        dims: { w: 77,   d: 32, h: 200 }, notes: 'Portant niche — combinaison + salopette + 2 Drona en haut' },
  { id: 'raskog-large-stack', name: 'RaskogLarge',     dims: { w: 35,   d: 45, h: 77  }, notes: 'Desserte roulante — mannequin + casquette' },
  { id: 'cuisine-stack',   name: 'Cuisine',         dims: { w: 100,  d: 60, h: 93  }, notes: 'Plan de travail, évier, plaques, frigo, meuble bas, meuble haut + 3 Drona' },
  { id: 'corridor-closet', name: 'Placard couloir', dims: { w: 60,   d: 50, h: 250 }, notes: 'Porte pivotante + 3 étagères' },
  { id: 'sdb-closet',      name: 'Placard SDB',     dims: { w: 110,  d: 60, h: 250 }, notes: 'Double porte coulissante + étagère triangulaire 170cm (X=70→180, Z=600→660)' },
];

export const CATEGORIES: Category[] = [
  { id: 'all',          label: 'Tout' },
  { id: 'future-purchases', label: '🛍️ Achats futurs' },
  { id: 'characters',   label: '👥 Personnages' },
  { id: 'animals',      label: '🐾 Animaux' },
  { id: 'robots',       label: '🤖 Robots' },
  { id: 'animations',   label: '🎬 Animations' },
  { id: 'spaces',       label: '🏠 Espaces & Pièces' },
  { id: 'actionnable',  label: '⚡ Actionnable' },
  { id: 'doors',        label: '🚪 Portes' },
  { id: 'storage',      label: 'Rangement' },
  { id: 'furniture',    label: 'Mobilier' },
  { id: 'tech',         label: 'Tech' },
  { id: 'kitchen',      label: 'Cuisine' },
  { id: 'bathroom',     label: 'Salle d\'eau' },
  { id: 'clothing',     label: 'Vêtements' },
  { id: 'decor',        label: 'Déco' },
  { id: 'consumable',   label: '🛒 Consomables' },
  { id: 'wigs',         label: '💇 Perruques' },
  { id: 'glbs',         label: 'GLBs', icon: 'bi-shuffle' },
];
// Mise à jour des catégories IKEA
