import fs from 'node:fs';
import path from 'node:path';
import {
  medicineSchema,
  type MedicineInput,
} from '../../src/modules/medicines/medicines.schema.js';

/**
 * Compact tuple definition for extended Indian retail pharmacy catalog.
 * [code, name, brandName, genericSalt, strength, manufacturer, category, dosageForm, packing, baseUnit, sellingUnit, conversionFactor, hsn, gstRate, mrp, purchasePrice, sellingPrice, scheduleClass, minStockLevel]
 */
type MedTuple = [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  number,
  string,
  number,
  number,
  number,
  number,
  string,
  number,
];

const EXTRA_MEDICINES: MedTuple[] = [
  // ---- ANALGESIC / ORTHO / PAIN (TABLETS) ----
  ['MED-TAB-101', 'Zerodol-P Tablet', 'Zerodol-P', 'Aceclofenac + Paracetamol', '100mg + 325mg', 'Ipca Labs', 'Analgesic / Antipyretic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 72, 48, 66, 'Schedule H', 40],
  ['MED-TAB-102', 'Zerodol-SP Tablet', 'Zerodol-SP', 'Aceclofenac + Paracetamol + Serratiopeptidase', '100mg + 325mg + 15mg', 'Ipca Labs', 'Analgesic / Antipyretic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 128, 86, 118, 'Schedule H', 40],
  ['MED-TAB-103', 'Hifenac-P Tablet', 'Hifenac-P', 'Aceclofenac + Paracetamol', '100mg + 325mg', 'Intas', 'Analgesic / Antipyretic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 98, 66, 90, 'Schedule H', 45],
  ['MED-TAB-104', 'Voveran SR 100 Tablet', 'Voveran', 'Diclofenac Sodium', '100mg', 'Novartis', 'Analgesic / Antipyretic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 145, 98, 134, 'Schedule H', 30],
  ['MED-TAB-105', 'Crocin Advance 500mg Tablet', 'Crocin', 'Paracetamol', '500mg', 'Haleon', 'Analgesic / Antipyretic', 'Tablet', '20 Tabs / Strip', 'Tablet', 'Strip', 20, '3004', 12, 34, 24, 32, 'OTC', 60],
  ['MED-TAB-106', 'Calpol 500mg Tablet', 'Calpol', 'Paracetamol', '500mg', 'GSK', 'Analgesic / Antipyretic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 16, 11, 15, 'OTC', 60],
  ['MED-TAB-107', 'Calpol 650mg Tablet', 'Calpol', 'Paracetamol', '650mg', 'GSK', 'Analgesic / Antipyretic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 33, 22, 31, 'OTC', 60],
  ['MED-TAB-108', 'Saridon Tablet', 'Saridon', 'Paracetamol + Propyphenazone + Caffeine', '250mg + 150mg + 50mg', 'Bayer', 'Analgesic / Antipyretic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 46, 33, 44, 'OTC', 50],
  ['MED-TAB-109', 'Meftal-Spas Tablet', 'Meftal-Spas', 'Mefenamic Acid + Dicyclomine', '250mg + 10mg', 'Blue Cross', 'Analgesic / Antipyretic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 54, 37, 50, 'Schedule H', 40],
  ['MED-TAB-110', 'Nucoxia 90 Tablet', 'Nucoxia', 'Etoricoxib', '90mg', 'Zydus', 'Ortho / Pain Relief', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 245, 168, 225, 'Schedule H', 30],
  ['MED-TAB-111', 'Nucoxia 60 Tablet', 'Nucoxia', 'Etoricoxib', '60mg', 'Zydus', 'Ortho / Pain Relief', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 185, 128, 170, 'Schedule H', 30],
  ['MED-TAB-112', 'Ultracet Tablet', 'Ultracet', 'Tramadol + Paracetamol', '37.5mg + 325mg', 'Janssen', 'Ortho / Pain Relief', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 265, 185, 248, 'Schedule H1', 30],
  ['MED-TAB-113', 'Ketorol-DT Tablet', 'Ketorol-DT', 'Ketorolac Tromethamine', '10mg', 'Dr. Reddys', 'Ortho / Pain Relief', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 152, 104, 142, 'Schedule H', 30],
  ['MED-TAB-114', 'Myoril 4mg Tablet', 'Myoril', 'Thiocolchicoside', '4mg', 'Sanofi', 'Ortho / Pain Relief', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 195, 134, 182, 'Schedule H', 20],
  ['MED-TAB-115', 'Chymoral Forte Tablet', 'Chymoral', 'Trypsin + Chymotrypsin', '100000 AU', 'Torrent', 'Ortho / Pain Relief', 'Tablet', '20 Tabs / Strip', 'Tablet', 'Strip', 20, '3004', 12, 465, 320, 435, 'Schedule H', 20],

  // ---- ANTIBIOTICS / ANTI-INFECTIVES (TABLETS) ----
  ['MED-TAB-116', 'Azee 500mg Tablet', 'Azee', 'Azithromycin', '500mg', 'Cipla', 'Antibiotic', 'Tablet', '5 Tabs / Strip', 'Tablet', 'Strip', 5, '3004', 12, 132, 88, 122, 'Schedule H1', 25],
  ['MED-TAB-117', 'Azee 250mg Tablet', 'Azee', 'Azithromycin', '250mg', 'Cipla', 'Antibiotic', 'Tablet', '6 Tabs / Strip', 'Tablet', 'Strip', 6, '3004', 12, 78, 52, 72, 'Schedule H1', 24],
  ['MED-TAB-118', 'Moxikind-CV 625 Tablet', 'Moxikind-CV', 'Amoxycillin + Clavulanic Acid', '500mg + 125mg', 'Mankind', 'Antibiotic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 195, 126, 178, 'Schedule H1', 40],
  ['MED-TAB-119', 'Clavam 625 Tablet', 'Clavam', 'Amoxycillin + Clavulanic Acid', '500mg + 125mg', 'Alkem', 'Antibiotic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 224, 152, 208, 'Schedule H1', 30],
  ['MED-TAB-120', 'Taxim-O 200 Tablet', 'Taxim-O', 'Cefixime', '200mg', 'Alkem', 'Antibiotic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 124, 82, 114, 'Schedule H1', 30],
  ['MED-TAB-121', 'Zifi 200 Tablet', 'Zifi', 'Cefixime', '200mg', 'FDC', 'Antibiotic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 118, 78, 108, 'Schedule H1', 30],
  ['MED-TAB-122', 'Cefakind 500 Tablet', 'Cefakind', 'Cefuroxime Axetil', '500mg', 'Mankind', 'Antibiotic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 395, 265, 365, 'Schedule H1', 20],
  ['MED-TAB-123', 'Ciplox 500 Tablet', 'Ciplox', 'Ciprofloxacin', '500mg', 'Cipla', 'Antibiotic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 48, 32, 44, 'Schedule H', 30],
  ['MED-TAB-124', 'Oflox 200 Tablet', 'Oflox', 'Ofloxacin', '200mg', 'Cipla', 'Antibiotic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 82, 54, 76, 'Schedule H', 30],
  ['MED-TAB-125', 'Oflox-OZ Tablet', 'Oflox-OZ', 'Ofloxacin + Ornidazole', '200mg + 500mg', 'Cipla', 'Antibiotic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 148, 96, 136, 'Schedule H', 30],
  ['MED-TAB-126', 'Levomac 500 Tablet', 'Levomac', 'Levofloxacin', '500mg', 'Macleods', 'Antibiotic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 105, 68, 96, 'Schedule H1', 20],
  ['MED-TAB-127', 'Doxy-1 L-DR Forte Tablet', 'Doxy-1', 'Doxycycline + Lactic Acid Bacillus', '100mg', 'USV', 'Antibiotic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 128, 86, 118, 'Schedule H', 20],
  ['MED-TAB-128', 'Flagyl 400 Tablet', 'Flagyl', 'Metronidazole', '400mg', 'Abbott', 'Antibiotic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 24, 16, 22, 'Schedule H', 45],
  ['MED-TAB-129', 'Norflox-TZ Tablet', 'Norflox-TZ', 'Norfloxacin + Tinidazole', '400mg + 600mg', 'Cipla', 'Antibiotic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 102, 68, 94, 'Schedule H', 30],
  ['MED-TAB-130', 'Fluconazole 150 Tablet', 'Forcan', 'Fluconazole', '150mg', 'Cipla', 'Antifungal', 'Tablet', '1 Tab / Strip', 'Tablet', 'Strip', 1, '3004', 12, 18, 11, 16, 'Schedule H', 20],
  ['MED-TAB-131', 'Terbicip 250 Tablet', 'Terbicip', 'Terbinafine', '250mg', 'Cipla', 'Antifungal', 'Tablet', '7 Tabs / Strip', 'Tablet', 'Strip', 7, '3004', 12, 185, 126, 172, 'Schedule H', 14],
  ['MED-TAB-132', 'Albendazole 400 Tablet', 'Zentel', 'Albendazole', '400mg', 'GSK', 'Antiparasitic', 'Tablet', '1 Tab / Strip', 'Tablet', 'Strip', 1, '3004', 12, 11, 7, 10, 'Schedule H', 30],
  ['MED-TAB-133', 'Acivir 800 DT Tablet', 'Acivir', 'Acyclovir', '800mg', 'Cipla', 'Antiviral', 'Tablet', '5 Tabs / Strip', 'Tablet', 'Strip', 5, '3004', 12, 215, 148, 200, 'Schedule H', 15],

  // ---- CARDIAC / BP / CHOLESTEROL (TABLETS) ----
  ['MED-TAB-134', 'Telma 40 Tablet', 'Telma', 'Telmisartan', '40mg', 'Glenmark', 'Cardiac', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 224, 152, 208, 'Schedule H', 45],
  ['MED-TAB-135', 'Telma-H Tablet', 'Telma-H', 'Telmisartan + Hydrochlorothiazide', '40mg + 12.5mg', 'Glenmark', 'Cardiac', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 298, 202, 276, 'Schedule H', 30],
  ['MED-TAB-136', 'Telma-AM Tablet', 'Telma-AM', 'Telmisartan + Amlodipine', '40mg + 5mg', 'Glenmark', 'Cardiac', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 285, 194, 265, 'Schedule H', 30],
  ['MED-TAB-137', 'Amlokind-AT Tablet', 'Amlokind-AT', 'Amlodipine + Atenolol', '5mg + 50mg', 'Mankind', 'Cardiac', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 72, 48, 66, 'Schedule H', 45],
  ['MED-TAB-138', 'Amlong 5mg Tablet', 'Amlong', 'Amlodipine', '5mg', 'Micro Labs', 'Cardiac', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 48, 32, 44, 'Schedule H', 45],
  ['MED-TAB-139', 'Metolar XR 50 Tablet', 'Metolar', 'Metoprolol Succinate', '50mg', 'Cipla', 'Cardiac', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 118, 80, 110, 'Schedule H', 30],
  ['MED-TAB-140', 'Concor 5mg Tablet', 'Concor', 'Bisoprolol', '5mg', 'Merck', 'Cardiac', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 108, 74, 100, 'Schedule H', 20],
  ['MED-TAB-141', 'Atorva 10mg Tablet', 'Atorva', 'Atorvastatin', '10mg', 'Zydus', 'Cardiac', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 92, 62, 85, 'Schedule H', 45],
  ['MED-TAB-142', 'Atorva 20mg Tablet', 'Atorva', 'Atorvastatin', '20mg', 'Zydus', 'Cardiac', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 198, 134, 184, 'Schedule H', 30],
  ['MED-TAB-143', 'Rosuvas 10mg Tablet', 'Rosuvas', 'Rosuvastatin', '10mg', 'Sun Pharma', 'Cardiac', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 265, 182, 248, 'Schedule H', 30],
  ['MED-TAB-144', 'Ecosprin 75 Tablet', 'Ecosprin', 'Aspirin', '75mg', 'USV', 'Cardiac', 'Tablet', '14 Tabs / Strip', 'Tablet', 'Strip', 14, '3004', 12, 6, 4, 5.5, 'Schedule H', 70],
  ['MED-TAB-145', 'Clopitab 75 Tablet', 'Clopitab', 'Clopidogrel', '75mg', 'Lupin', 'Cardiac', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 118, 78, 108, 'Schedule H', 30],
  ['MED-TAB-146', 'Dytor 10mg Tablet', 'Dytor', 'Torsemide', '10mg', 'Cipla', 'Cardiac', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 112, 76, 104, 'Schedule H', 30],
  ['MED-TAB-147', 'Lasix 40mg Tablet', 'Lasix', 'Furosemide', '40mg', 'Sanofi', 'Cardiac', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 18, 12, 16.5, 'Schedule H', 45],

  // ---- ANTIDIABETIC (TABLETS) ----
  ['MED-TAB-148', 'Glycomet 500 SR Tablet', 'Glycomet', 'Metformin', '500mg', 'USV', 'Antidiabetic', 'Tablet', '20 Tabs / Strip', 'Tablet', 'Strip', 20, '3004', 12, 46, 31, 43, 'Schedule G', 60],
  ['MED-TAB-149', 'Glycomet-GP 1 Tablet', 'Glycomet-GP', 'Glimepiride + Metformin', '1mg + 500mg', 'USV', 'Antidiabetic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 148, 102, 138, 'Schedule G', 45],
  ['MED-TAB-150', 'Glycomet-GP 2 Tablet', 'Glycomet-GP', 'Glimepiride + Metformin', '2mg + 500mg', 'USV', 'Antidiabetic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 224, 154, 208, 'Schedule G', 45],
  ['MED-TAB-151', 'Galvus Met 50/500 Tablet', 'Galvus Met', 'Vildagliptin + Metformin', '50mg + 500mg', 'Novartis', 'Antidiabetic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 345, 240, 322, 'Schedule G', 30],
  ['MED-TAB-152', 'Janumet 50/500 Tablet', 'Janumet', 'Sitagliptin + Metformin', '50mg + 500mg', 'MSD', 'Antidiabetic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 495, 348, 465, 'Schedule G', 30],
  ['MED-TAB-153', 'Jardiance 10mg Tablet', 'Jardiance', 'Empagliflozin', '10mg', 'Boehringer', 'Antidiabetic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 540, 385, 510, 'Schedule G', 20],
  ['MED-TAB-154', 'Forxiga 10mg Tablet', 'Forxiga', 'Dapagliflozin', '10mg', 'AstraZeneca', 'Antidiabetic', 'Tablet', '14 Tabs / Strip', 'Tablet', 'Strip', 14, '3004', 12, 560, 398, 528, 'Schedule G', 14],
  ['MED-TAB-155', 'Amaryl 2mg Tablet', 'Amaryl', 'Glimepiride', '2mg', 'Sanofi', 'Antidiabetic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 165, 114, 154, 'Schedule G', 30],
  ['MED-TAB-156', 'Istamet 50/500 Tablet', 'Istamet', 'Sitagliptin + Metformin', '50mg + 500mg', 'Sun Pharma', 'Antidiabetic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 265, 184, 248, 'Schedule G', 30],

  // ---- GASTRO / ANTACID / ANTIEMETIC (TABLETS) ----
  ['MED-TAB-157', 'Pan 40 Tablet', 'Pan', 'Pantoprazole', '40mg', 'Alkem', 'Antacid / Gastro', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 165, 112, 152, 'Schedule H', 45],
  ['MED-TAB-158', 'Pantocid 40 Tablet', 'Pantocid', 'Pantoprazole', '40mg', 'Sun Pharma', 'Antacid / Gastro', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 178, 120, 164, 'Schedule H', 45],
  ['MED-TAB-159', 'Aciloc 150 Tablet', 'Aciloc', 'Ranitidine', '150mg', 'Cadila', 'Antacid / Gastro', 'Tablet', '30 Tabs / Strip', 'Tablet', 'Strip', 30, '3004', 12, 42, 28, 39, 'Schedule H', 60],
  ['MED-TAB-160', 'Ondem 4mg Tablet', 'Ondem', 'Ondansetron', '4mg', 'Alkem', 'Antacid / Gastro', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 54, 36, 50, 'Schedule H', 40],
  ['MED-TAB-161', 'Vomikind 4 MD Tablet', 'Vomikind', 'Ondansetron', '4mg', 'Mankind', 'Antacid / Gastro', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 48, 31, 44, 'Schedule H', 40],
  ['MED-TAB-162', 'Domstal 10mg Tablet', 'Domstal', 'Domperidone', '10mg', 'Torrent', 'Antacid / Gastro', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 44, 29, 41, 'Schedule H', 30],
  ['MED-TAB-163', 'Eldoper Capsule-Tab 2mg', 'Eldoper', 'Loperamide', '2mg', 'Micro Labs', 'Antacid / Gastro', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 28, 18, 26, 'OTC', 30],
  ['MED-TAB-164', 'Udiliv 300 Tablet', 'Udiliv', 'Ursodeoxycholic Acid', '300mg', 'Abbott', 'Antacid / Gastro', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 695, 485, 650, 'Schedule H', 15],

  // ---- ANTIALLERGIC / RESPIRATORY / THYROID / NEURO / WOMEN'S HEALTH ----
  ['MED-TAB-165', 'Montair-LC Tablet', 'Montair-LC', 'Montelukast + Levocetirizine', '10mg + 5mg', 'Cipla', 'Antiallergic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 312, 212, 288, 'Schedule H', 45],
  ['MED-TAB-166', 'Montek-LC Tablet', 'Montek-LC', 'Montelukast + Levocetirizine', '10mg + 5mg', 'Sun Pharma', 'Antiallergic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 325, 222, 300, 'Schedule H', 45],
  ['MED-TAB-167', 'Okacet 10mg Tablet', 'Okacet', 'Cetirizine', '10mg', 'Cipla', 'Antiallergic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 22, 14, 20, 'Schedule H', 50],
  ['MED-TAB-168', 'Allegra 180mg Tablet', 'Allegra', 'Fexofenadine', '180mg', 'Sanofi', 'Antiallergic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 275, 190, 256, 'Schedule H', 30],
  ['MED-TAB-169', 'Sinarest New Tablet', 'Sinarest', 'Paracetamol + Phenylephrine + Chlorpheniramine', '500mg + 10mg + 2mg', 'Centaur', 'Respiratory', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 62, 42, 58, 'Schedule H', 40],
  ['MED-TAB-170', 'Cheston Cold Tablet', 'Cheston Cold', 'Cetirizine + Paracetamol + Phenylephrine', '5mg + 325mg + 10mg', 'Cipla', 'Respiratory', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 48, 32, 44, 'Schedule H', 40],
  ['MED-TAB-171', 'Thyronorm 50mcg Tablet', 'Thyronorm', 'Thyroxine Sodium', '50mcg', 'Abbott', 'Hormonal / Thyroid', 'Tablet', '120 Tabs / Bottle', 'Tablet', 'Bottle', 120, '3004', 12, 165, 118, 156, 'Schedule H', 20],
  ['MED-TAB-172', 'Thyronorm 100mcg Tablet', 'Thyronorm', 'Thyroxine Sodium', '100mcg', 'Abbott', 'Hormonal / Thyroid', 'Tablet', '120 Tabs / Bottle', 'Tablet', 'Bottle', 120, '3004', 12, 195, 138, 184, 'Schedule H', 20],
  ['MED-TAB-173', 'Eltroxin 25mcg Tablet', 'Eltroxin', 'Levothyroxine', '25mcg', 'GSK', 'Hormonal / Thyroid', 'Tablet', '100 Tabs / Bottle', 'Tablet', 'Bottle', 100, '3004', 12, 148, 105, 140, 'Schedule H', 20],
  ['MED-TAB-174', 'Wysolone 10mg Tablet', 'Wysolone', 'Prednisolone', '10mg', 'Pfizer', 'Hormonal / Steroid', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 22, 15, 20, 'Schedule H', 30],
  ['MED-TAB-175', 'Defcort 6mg Tablet', 'Defcort', 'Deflazacort', '6mg', 'Macleods', 'Hormonal / Steroid', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 128, 86, 118, 'Schedule H', 20],
  ['MED-TAB-176', 'Vertin 16mg Tablet', 'Vertin', 'Betahistine', '16mg', 'Abbott', 'Neuro / CNS', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 245, 168, 228, 'Schedule H', 30],
  ['MED-TAB-177', 'Pregabalin-M 75 Tablet', 'Pregeb-M', 'Pregabalin + Methylcobalamin', '75mg + 750mcg', 'Torrent', 'Neuro / CNS', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 215, 148, 200, 'Schedule H', 20],
  ['MED-TAB-178', 'Gabantin-NT 100 Tablet', 'Gabantin-NT', 'Gabapentin + Nortriptyline', '100mg + 10mg', 'Sun Pharma', 'Neuro / CNS', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 295, 204, 275, 'Schedule H', 15],
  ['MED-TAB-179', 'Eptoin 100mg Tablet', 'Eptoin', 'Phenytoin Sodium', '100mg', 'Abbott', 'Neuro / CNS', 'Tablet', '100 Tabs / Bottle', 'Tablet', 'Bottle', 100, '3004', 12, 198, 140, 186, 'Schedule H', 10],
  ['MED-TAB-180', 'Nexito 10mg Tablet', 'Nexito', 'Escitalopram', '10mg', 'Sun Pharma', 'Neuro / CNS', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 152, 104, 142, 'Schedule H', 15],
  ['MED-TAB-181', 'Shelcal 500 Tablet', 'Shelcal', 'Calcium + Vitamin D3', '500mg + 250 IU', 'Torrent', 'Vitamin / Supplement', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 142, 96, 132, 'OTC', 45],
  ['MED-TAB-182', 'Limcee 500mg Chewable Tablet', 'Limcee', 'Vitamin C', '500mg', 'Abbott', 'Vitamin / Supplement', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 25, 17, 23, 'OTC', 60],
  ['MED-TAB-183', 'Neurobion Forte Tablet', 'Neurobion', 'Vitamin B Complex', 'Multi B', 'Procter & Gamble', 'Vitamin / Supplement', 'Tablet', '30 Tabs / Strip', 'Tablet', 'Strip', 30, '3004', 12, 42, 29, 39, 'OTC', 60],
  ['MED-TAB-184', 'Folvite 5mg Tablet', 'Folvite', 'Folic Acid', '5mg', 'Pfizer', 'Women Health', 'Tablet', '45 Tabs / Strip', 'Tablet', 'Strip', 45, '3004', 12, 74, 52, 68, 'OTC', 45],
  ['MED-TAB-185', 'Duphaston 10mg Tablet', 'Duphaston', 'Dydrogesterone', '10mg', 'Abbott', 'Women Health', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 795, 560, 745, 'Schedule H', 10],
  ['MED-TAB-186', 'Tranexa 500mg Tablet', 'Tranexa', 'Tranexamic Acid', '500mg', 'MacLeods', 'Women Health', 'Tablet', '6 Tabs / Strip', 'Tablet', 'Strip', 6, '3004', 12, 138, 92, 126, 'Schedule H', 18],
  ['MED-TAB-187', 'Urimax 0.4mg Tablet', 'Urimax', 'Tamsulosin', '0.4mg', 'Cipla', 'Urology', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 340, 234, 316, 'Schedule H', 15],
  ['MED-TAB-188', 'Zyloric 100mg Tablet', 'Zyloric', 'Allopurinol', '100mg', 'GSK', 'Ortho / Pain Relief', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 28, 19, 26, 'Schedule H', 20],
  ['MED-TAB-189', 'Zincovit Tablet', 'Zincovit', 'Multivitamin + Zinc', 'Multi', 'Apex Labs', 'Vitamin / Supplement', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '2106', 18, 110, 74, 102, 'OTC', 45],

  // ---- CAPSULES ----
  ['MED-CAP-101', 'Pantop-D Capsule', 'Pantop-D', 'Pantoprazole + Domperidone', '40mg + 30mg', 'Aristo', 'Antacid / Gastro', 'Capsule', '15 Caps / Strip', 'Capsule', 'Strip', 15, '3004', 12, 195, 130, 180, 'Schedule H', 45],
  ['MED-CAP-102', 'Razo-D Capsule', 'Razo-D', 'Rabeprazole + Domperidone', '20mg + 30mg', 'Dr. Reddys', 'Antacid / Gastro', 'Capsule', '15 Caps / Strip', 'Capsule', 'Strip', 15, '3004', 12, 248, 168, 228, 'Schedule H', 30],
  ['MED-CAP-103', 'Rabekind-DSR Capsule', 'Rabekind-DSR', 'Rabeprazole + Domperidone SR', '20mg + 30mg', 'Mankind', 'Antacid / Gastro', 'Capsule', '10 Caps / Strip', 'Capsule', 'Strip', 10, '3004', 12, 118, 76, 108, 'Schedule H', 30],
  ['MED-CAP-104', 'Sompraz-D 40 Capsule', 'Sompraz-D', 'Esomeprazole + Domperidone', '40mg + 30mg', 'Sun Pharma', 'Antacid / Gastro', 'Capsule', '15 Caps / Strip', 'Capsule', 'Strip', 15, '3004', 12, 275, 188, 255, 'Schedule H', 30],
  ['MED-CAP-105', 'Omez-D Capsule', 'Omez-D', 'Omeprazole + Domperidone', '20mg + 10mg', 'Dr. Reddys', 'Antacid / Gastro', 'Capsule', '15 Caps / Strip', 'Capsule', 'Strip', 15, '3004', 12, 188, 126, 174, 'Schedule H', 45],
  ['MED-CAP-106', 'Mox 500mg Capsule', 'Mox', 'Amoxycillin', '500mg', 'Sun Pharma', 'Antibiotic', 'Capsule', '15 Caps / Strip', 'Capsule', 'Strip', 15, '3004', 12, 112, 74, 102, 'Schedule H', 30],
  ['MED-CAP-107', 'Doxt-SL Capsule', 'Doxt-SL', 'Doxycycline + Lactic Acid Bacillus', '100mg', 'Dr. Reddys', 'Antibiotic', 'Capsule', '10 Caps / Strip', 'Capsule', 'Strip', 10, '3004', 12, 142, 94, 130, 'Schedule H', 20],
  ['MED-CAP-108', 'Becadexamin Capsule', 'Becadexamin', 'Multivitamin + Minerals', 'Multi', 'GSK', 'Vitamin / Supplement', 'Capsule', '30 Caps / Bottle', 'Capsule', 'Bottle', 30, '2106', 18, 52, 36, 48, 'OTC', 30],
  ['MED-CAP-109', 'Evion 400 Capsule', 'Evion', 'Vitamin E', '400mg', 'Merck', 'Vitamin / Supplement', 'Capsule', '10 Caps / Strip', 'Capsule', 'Strip', 10, '3004', 12, 39, 27, 36, 'OTC', 40],
  ['MED-CAP-110', 'Evion 600 Capsule', 'Evion', 'Vitamin E', '600mg', 'Merck', 'Vitamin / Supplement', 'Capsule', '10 Caps / Strip', 'Capsule', 'Strip', 10, '3004', 12, 58, 40, 54, 'OTC', 30],
  ['MED-CAP-111', 'Uprise-D3 60K Capsule', 'Uprise-D3', 'Cholecalciferol (Vitamin D3)', '60000 IU', 'Alkem', 'Vitamin / Supplement', 'Capsule', '4 Caps / Strip', 'Capsule', 'Strip', 4, '3004', 12, 128, 84, 118, 'OTC', 24],
  ['MED-CAP-112', 'Autrin Capsule', 'Autrin', 'Iron + Folic Acid + Vitamin B12', 'Combo', 'Pfizer', 'Vitamin / Supplement', 'Capsule', '30 Caps / Strip', 'Capsule', 'Strip', 30, '3004', 12, 185, 128, 172, 'OTC', 30],
  ['MED-CAP-113', 'Econorm Capsule', 'Econorm', 'Saccharomyces boulardii', '250mg', 'Dr. Reddys', 'Antacid / Gastro', 'Capsule', '6 Caps / Strip', 'Capsule', 'Strip', 6, '3004', 12, 265, 182, 246, 'OTC', 18],
  ['MED-CAP-114', 'Darolac Capsule', 'Darolac', 'Probiotic Blend', '2.5B CFU', 'Aristo', 'Antacid / Gastro', 'Capsule', '10 Caps / Strip', 'Capsule', 'Strip', 10, '3004', 12, 165, 112, 152, 'OTC', 20],
  ['MED-CAP-115', 'Candiforce 200 Capsule', 'Candiforce', 'Itraconazole', '200mg', 'Mankind', 'Antifungal', 'Capsule', '7 Caps / Strip', 'Capsule', 'Strip', 7, '3004', 12, 168, 112, 154, 'Schedule H', 14],
  ['MED-CAP-116', 'Itracare 100 Capsule', 'Itracare', 'Itraconazole', '100mg', 'Cipla', 'Antifungal', 'Capsule', '10 Caps / Strip', 'Capsule', 'Strip', 10, '3004', 12, 145, 96, 134, 'Schedule H', 20],
  ['MED-CAP-117', 'Pudin Hara Pearls', 'Pudin Hara', 'Pudina Satva', '180mg', 'Dabur', 'OTC / General', 'Capsule', '10 Caps / Strip', 'Capsule', 'Strip', 10, '3004', 12, 32, 22, 30, 'OTC', 30],
  ['MED-CAP-118', 'Seven Seas Cod Liver Oil', 'Seven Seas', 'Omega-3 Fatty Acids', '300mg', 'Procter & Gamble', 'Vitamin / Supplement', 'Capsule', '100 Caps / Bottle', 'Capsule', 'Bottle', 100, '2106', 18, 345, 245, 325, 'OTC', 15],
  ['MED-CAP-119', 'A-to-Z NS Capsule', 'A-to-Z', 'Multivitamin + Antioxidant', 'Multi', 'Alkem', 'Vitamin / Supplement', 'Capsule', '15 Caps / Strip', 'Capsule', 'Strip', 15, '2106', 18, 168, 114, 156, 'OTC', 30],
  ['MED-CAP-120', 'Meprate 10mg Cap-Tab', 'Meprate', 'Medroxyprogesterone Acetate', '10mg', 'Serum', 'Women Health', 'Capsule', '10 Caps / Strip', 'Capsule', 'Strip', 10, '3004', 12, 68, 46, 62, 'Schedule H', 20],

  // ---- SYRUPS / SUSPENSIONS / DRY SYRUPS ----
  ['MED-SYR-101', 'Grilinctus Syrup 100ml', 'Grilinctus', 'Dextromethorphan + Chlorpheniramine + Guaifenesin', 'Combo', 'Franco-Indian', 'Respiratory', 'Syrup', '100ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 138, 94, 128, 'Schedule H', 15],
  ['MED-SYR-102', 'Alex Cough Syrup 100ml', 'Alex', 'Phenylephrine + Chlorpheniramine + Dextromethorphan', 'Combo', 'Glenmark', 'Respiratory', 'Syrup', '100ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 135, 92, 125, 'Schedule H', 15],
  ['MED-SYR-103', 'Corex-DX Syrup 100ml', 'Corex-DX', 'Chlorpheniramine + Dextromethorphan', 'Combo', 'Pfizer', 'Respiratory', 'Syrup', '100ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 145, 98, 135, 'Schedule H', 15],
  ['MED-SYR-104', 'Zedex Cough Syrup 100ml', 'Zedex', 'Bromhexine + Dextromethorphan', 'Combo', 'Dr. Reddys', 'Respiratory', 'Syrup', '100ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 152, 102, 140, 'Schedule H', 15],
  ['MED-SYR-105', 'Honitus Herbal Syrup 100ml', 'Honitus', 'Tulsi + Mulethi + Honey', 'Herbal', 'Dabur', 'OTC / General', 'Syrup', '100ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 115, 78, 108, 'OTC', 20],
  ['MED-SYR-106', 'Gelusil MPS Liquid 200ml', 'Gelusil', 'Aluminium Hydroxide + Magnesium + Simethicone', 'Combo', 'Pfizer', 'Antacid / Gastro', 'Syrup', '200ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 124, 86, 116, 'OTC', 20],
  ['MED-SYR-107', 'Mucaine Gel Mint 200ml', 'Mucaine', 'Oxetacaine + Aluminium + Magnesium', 'Combo', 'Pfizer', 'Antacid / Gastro', 'Syrup', '200ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 238, 162, 222, 'Schedule H', 12],
  ['MED-SYR-108', 'Sucrafil Suspension 200ml', 'Sucrafil', 'Sucralfate', '1g / 10ml', 'Fourrts', 'Antacid / Gastro', 'Suspension', '200ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 215, 146, 198, 'Schedule H', 12],
  ['MED-SYR-109', 'Duphalac Solution 150ml', 'Duphalac', 'Lactulose', '3.35g / 5ml', 'Abbott', 'Antacid / Gastro', 'Syrup', '150ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 245, 170, 228, 'Schedule H', 12],
  ['MED-SYR-110', 'Liv.52 DS Syrup 200ml', 'Liv.52', 'Herbal Hepatoprotective', 'DS', 'Himalaya', 'OTC / General', 'Syrup', '200ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 195, 134, 182, 'OTC', 15],
  ['MED-SYR-111', 'Dexorange Syrup 200ml', 'Dexorange', 'Ferric Ammonium Citrate + B12 + Folic', 'Combo', 'Franco-Indian', 'Vitamin / Supplement', 'Syrup', '200ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 182, 124, 170, 'OTC', 18],
  ['MED-SYR-112', 'Zincovit Syrup 200ml', 'Zincovit', 'Multivitamin + Zinc', 'Multi', 'Apex Labs', 'Vitamin / Supplement', 'Syrup', '200ml Bottle', 'Bottle', 'Bottle', 1, '2106', 18, 155, 106, 144, 'OTC', 15],
  ['MED-SYR-113', 'Orofer-XT Syrup 150ml', 'Orofer-XT', 'Ferrous Ascorbate + Folic Acid', 'Combo', 'Emcure', 'Vitamin / Supplement', 'Syrup', '150ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 248, 172, 232, 'OTC', 12],
  ['MED-SYR-114', 'Alkasol Oral Solution 100ml', 'Alkasol', 'Disodium Hydrogen Citrate', '1.4g / 5ml', 'Stadmed', 'Urology', 'Syrup', '100ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 118, 80, 110, 'Schedule H', 15],
  ['MED-SUS-101', 'Ibugesic Plus Suspension 60ml', 'Ibugesic', 'Ibuprofen + Paracetamol', '100mg + 162.5mg', 'Cipla', 'Pediatric', 'Suspension', '60ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 48, 32, 44, 'OTC', 20],
  ['MED-SUS-102', 'Meftal-P Suspension 60ml', 'Meftal-P', 'Mefenamic Acid', '100mg / 5ml', 'Blue Cross', 'Pediatric', 'Suspension', '60ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 44, 29, 41, 'Schedule H', 20],
  ['MED-SUS-103', 'Crocin 240 DS Suspension 60ml', 'Crocin', 'Paracetamol', '240mg / 5ml', 'Haleon', 'Pediatric', 'Suspension', '60ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 58, 39, 54, 'OTC', 20],
  ['MED-SUS-104', 'Azee 200 Dry Syrup 15ml', 'Azee', 'Azithromycin', '200mg / 5ml', 'Cipla', 'Pediatric', 'Suspension', '15ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 56, 38, 52, 'Schedule H1', 15],
  ['MED-SUS-105', 'Taxim-O Dry Syrup 30ml', 'Taxim-O', 'Cefixime', '50mg / 5ml', 'Alkem', 'Pediatric', 'Suspension', '30ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 54, 36, 50, 'Schedule H1', 15],
  ['MED-SUS-106', 'Ondem Syrup 30ml', 'Ondem', 'Ondansetron', '2mg / 5ml', 'Alkem', 'Pediatric', 'Syrup', '30ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 42, 28, 39, 'Schedule H', 15],
  ['MED-SUS-107', 'Sinarest Oral Suspension 60ml', 'Sinarest', 'Paracetamol + Phenylephrine + CPM', 'Combo', 'Centaur', 'Pediatric', 'Suspension', '60ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 74, 50, 68, 'Schedule H', 15],
  ['MED-SUS-108', 'Montair-LC Kid Syrup 60ml', 'Montair-LC', 'Montelukast + Levocetirizine', '4mg + 2.5mg', 'Cipla', 'Pediatric', 'Syrup', '60ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 128, 86, 118, 'Schedule H', 15],

  // ---- INJECTIONS & IV FLUIDS ----
  ['MED-INJ-101', 'Monocef 1g Injection', 'Monocef', 'Ceftriaxone', '1g', 'Aristo', 'Critical Care / IV Fluids', 'Injection', '1 Vial', 'Vial', 'Vial', 1, '3004', 12, 68, 42, 62, 'Schedule H1', 20],
  ['MED-INJ-102', 'Monocef-SB 1.5g Injection', 'Monocef-SB', 'Ceftriaxone + Sulbactam', '1g + 500mg', 'Aristo', 'Critical Care / IV Fluids', 'Injection', '1 Vial', 'Vial', 'Vial', 1, '3004', 12, 165, 108, 152, 'Schedule H1', 15],
  ['MED-INJ-103', 'Pantocid IV 40mg Injection', 'Pantocid', 'Pantoprazole', '40mg', 'Sun Pharma', 'Critical Care / IV Fluids', 'Injection', '1 Vial', 'Vial', 'Vial', 1, '3004', 12, 54, 34, 48, 'Schedule H', 20],
  ['MED-INJ-104', 'Emeset 4mg Injection 2ml', 'Emeset', 'Ondansetron', '4mg / 2ml', 'Cipla', 'Critical Care / IV Fluids', 'Injection', '1 Ampoule', 'Ampoule', 'Ampoule', 1, '3004', 12, 16, 10, 14, 'Schedule H', 30],
  ['MED-INJ-105', 'Dynapar AQ 75mg Injection', 'Dynapar', 'Diclofenac Sodium', '75mg / 1ml', 'Troikaa', 'Ortho / Pain Relief', 'Injection', '1 Ampoule', 'Ampoule', 'Ampoule', 1, '3004', 12, 34, 21, 30, 'Schedule H', 25],
  ['MED-INJ-106', 'Avil 2ml Injection', 'Avil', 'Pheniramine Maleate', '22.75mg / ml', 'Sanofi', 'Antiallergic', 'Injection', '1 Ampoule', 'Ampoule', 'Ampoule', 1, '3004', 12, 11, 7, 10, 'Schedule H', 30],
  ['MED-INJ-107', 'Dexona 2ml Injection', 'Dexona', 'Dexamethasone', '4mg / ml', 'Zydus', 'Critical Care / IV Fluids', 'Injection', '1 Vial', 'Vial', 'Vial', 1, '3004', 12, 14, 9, 12.5, 'Schedule H', 30],
  ['MED-INJ-108', 'Hydrocort 100mg Injection', 'Primacort', 'Hydrocortisone', '100mg', 'Macleods', 'Critical Care / IV Fluids', 'Injection', '1 Vial', 'Vial', 'Vial', 1, '3004', 12, 52, 34, 48, 'Schedule H', 15],
  ['MED-INJ-109', 'Mikacin 500mg Injection', 'Mikacin', 'Amikacin', '500mg', 'Aristo', 'Antibiotic', 'Injection', '1 Vial', 'Vial', 'Vial', 1, '3004', 12, 118, 76, 108, 'Schedule H1', 15],
  ['MED-INJ-110', 'Tazloc-Pip 4.5g Injection', 'Piptaz', 'Piperacillin + Tazobactam', '4.5g', 'Cipla', 'Critical Care / IV Fluids', 'Injection', '1 Vial', 'Vial', 'Vial', 1, '3004', 12, 495, 320, 460, 'Schedule H1', 10],
  ['MED-INJ-111', 'Human Mixtard 30/70 Vial', 'Mixtard', 'Human Insulin', '40 IU/ml 10ml', 'Novo Nordisk', 'Antidiabetic', 'Injection', '10ml Vial', 'Vial', 'Vial', 1, '3004', 5, 198, 152, 188, 'Schedule G', 10],
  ['MED-INJ-112', 'Lantus SoloStar Pen 100 IU', 'Lantus', 'Insulin Glargine', '100 IU/ml 3ml', 'Sanofi', 'Antidiabetic', 'Injection', '1 Pen', 'Pen', 'Pen', 1, '3004', 5, 690, 540, 660, 'Schedule G', 6],
  ['MED-INJ-113', 'Neurobion Forte 2ml Injection', 'Neurobion', 'Vitamin B1 + B6 + B12', '2ml', 'Procter & Gamble', 'Vitamin / Supplement', 'Injection', '1 Ampoule', 'Ampoule', 'Ampoule', 1, '3004', 12, 18, 12, 16, 'OTC', 30],
  ['MED-INJ-114', 'Tetanus Toxoid 0.5ml Amp', 'TT Vaccine', 'Tetanus Toxoid', '0.5ml', 'Serum Institute', 'Critical Care / IV Fluids', 'Injection', '1 Ampoule', 'Ampoule', 'Ampoule', 1, '3002', 5, 14, 9, 13, 'Schedule H', 25],
  ['MED-INJ-115', 'Normal Saline (NS) 500ml', 'NS', 'Sodium Chloride', '0.9% w/v', 'Baxter', 'Critical Care / IV Fluids', 'Injection', '500ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 38, 22, 34, 'Schedule H', 20],
  ['MED-INJ-116', 'Ringer Lactate (RL) 500ml', 'RL', 'Compound Sodium Lactate', '500ml', 'Baxter', 'Critical Care / IV Fluids', 'Injection', '500ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 46, 28, 42, 'Schedule H', 20],
  ['MED-INJ-117', 'Dextrose 5% (D5) 500ml', 'D5', 'Dextrose', '5% w/v', 'Baxter', 'Critical Care / IV Fluids', 'Injection', '500ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 42, 25, 38, 'Schedule H', 15],
  ['MED-INJ-118', 'DNS 500ml IV Fluid', 'DNS', 'Dextrose + Sodium Chloride', '5% + 0.9%', 'Otsuka', 'Critical Care / IV Fluids', 'Injection', '500ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 44, 27, 40, 'Schedule H', 15],
  ['MED-INJ-119', 'Metrogyl 100ml IV Bottle', 'Metrogyl', 'Metronidazole', '500mg / 100ml', 'JB Chemicals', 'Critical Care / IV Fluids', 'Injection', '100ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 28, 17, 25, 'Schedule H', 20],
  ['MED-INJ-120', 'Paracetamol IV 100ml Infusion', 'Pacimol IV', 'Paracetamol', '1g / 100ml', 'Ipca Labs', 'Critical Care / IV Fluids', 'Injection', '100ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 65, 42, 58, 'Schedule H', 15],

  // ---- DROPS & SPRAYS (OPHTHALMIC / ENT / PEDIATRIC) ----
  ['MED-DRP-101', 'Refresh Tears Eye Drops 10ml', 'Refresh Tears', 'Carboxymethylcellulose', '0.5%', 'Allergan', 'Ophthalmic / ENT', 'Drops', '10ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 168, 118, 158, 'OTC', 15],
  ['MED-DRP-102', 'Moxifloxacin Eye Drops 5ml', 'Moxicip', 'Moxifloxacin', '0.5%', 'Cipla', 'Ophthalmic / ENT', 'Drops', '5ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 148, 98, 136, 'Schedule H', 12],
  ['MED-DRP-103', 'Toba Eye Drops 5ml', 'Toba', 'Tobramycin', '0.3%', 'Sun Pharma', 'Ophthalmic / ENT', 'Drops', '5ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 92, 62, 85, 'Schedule H', 12],
  ['MED-DRP-104', 'I-Kul Eye Drops 10ml', 'I-Kul', 'Naphazoline + CMC', 'Combo', 'Entod', 'Ophthalmic / ENT', 'Drops', '10ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 54, 36, 50, 'OTC', 15],
  ['MED-DRP-105', 'Otrivin Oxy Fast Relief 10ml', 'Otrivin', 'Oxymetazoline', '0.05%', 'Haleon', 'Ophthalmic / ENT', 'Drops', '10ml Spray', 'Bottle', 'Bottle', 1, '3004', 12, 108, 76, 100, 'OTC', 20],
  ['MED-DRP-106', 'Otrivin Paediatric 10ml', 'Otrivin', 'Xylometazoline', '0.05%', 'Haleon', 'Pediatric', 'Drops', '10ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 72, 50, 66, 'OTC', 15],
  ['MED-DRP-107', 'Nasoclear Saline Nasal Spray', 'Nasoclear', 'Sodium Chloride', '0.65%', 'Cadila', 'Ophthalmic / ENT', 'Drops', '20ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 68, 46, 62, 'OTC', 15],
  ['MED-DRP-108', 'Candid Ear Drops 10ml', 'Candid', 'Clotrimazole', '1%', 'Glenmark', 'Ophthalmic / ENT', 'Drops', '10ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 84, 56, 78, 'Schedule H', 12],
  ['MED-DRP-109', 'Soliwax Ear Drops 10ml', 'Soliwax', 'Paradichlorobenzene + Benzocaine', 'Combo', 'Garg', 'Ophthalmic / ENT', 'Drops', '10ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 92, 62, 85, 'Schedule H', 10],
  ['MED-DRP-110', 'Calpol Paediatric Drops 15ml', 'Calpol', 'Paracetamol', '100mg / ml', 'GSK', 'Pediatric', 'Drops', '15ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 34, 23, 31, 'OTC', 20],
  ['MED-DRP-111', 'Colicaid Drops 15ml', 'Colicaid', 'Simethicone + Dill Oil + Fennel', 'Combo', 'Meyer', 'Pediatric', 'Drops', '15ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 72, 48, 66, 'OTC', 15],
  ['MED-DRP-112', 'D3 Must Drops 15ml', 'D3 Must', 'Cholecalciferol', '400 IU/ml', 'Mankind', 'Pediatric', 'Drops', '15ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 98, 66, 90, 'OTC', 15],
  ['MED-DRP-113', 'Flomist Nasal Spray 10ml', 'Flomist', 'Fluticasone Propionate', '50mcg/spray', 'Cipla', 'Ophthalmic / ENT', 'Drops', '120 Sprays', 'Bottle', 'Bottle', 1, '3004', 12, 395, 272, 368, 'Schedule H', 10],
  ['MED-DRP-114', 'Duonase Nasal Spray 9.8ml', 'Duonase', 'Azelastine + Fluticasone', 'Combo', 'Cipla', 'Ophthalmic / ENT', 'Drops', '1 Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 498, 344, 465, 'Schedule H', 8],

  // ---- CREAMS / OINTMENTS / GELS / LOTIONS ----
  ['MED-CRM-101', 'Volini Pain Relief Gel 75g', 'Volini', 'Diclofenac + Linseed Oil + Menthol', 'Combo', 'Sun Pharma', 'Ortho / Pain Relief', 'Gel', '75g Tube', 'Tube', 'Tube', 1, '3004', 12, 245, 170, 228, 'OTC', 15],
  ['MED-CRM-102', 'Moov Pain Relief Cream 50g', 'Moov', 'Wintergreen Oil + Turpentine + Menthol', 'Combo', 'Reckitt', 'Ortho / Pain Relief', 'Cream / Ointment', '50g Tube', 'Tube', 'Tube', 1, '3004', 12, 185, 130, 172, 'OTC', 15],
  ['MED-CRM-103', 'Soframycin Skin Cream 30g', 'Soframycin', 'Framycetin Sulphate', '1%', 'Sanofi', 'Dermatology', 'Cream / Ointment', '30g Tube', 'Tube', 'Tube', 1, '3004', 12, 62, 42, 58, 'Schedule H', 20],
  ['MED-CRM-104', 'T-Bact 2% Ointment 5g', 'T-Bact', 'Mupirocin', '2%', 'GSK', 'Dermatology', 'Cream / Ointment', '5g Tube', 'Tube', 'Tube', 1, '3004', 12, 142, 98, 132, 'Schedule H', 15],
  ['MED-CRM-105', 'Neosporin Powder/Ointment 20g', 'Neosporin', 'Neomycin + Polymyxin B + Bacitracin', 'Combo', 'GSK', 'Dermatology', 'Cream / Ointment', '20g Tube', 'Tube', 'Tube', 1, '3004', 12, 128, 88, 118, 'Schedule H', 15],
  ['MED-CRM-106', 'Burnol Antiseptic Cream 20g', 'Burnol', 'Aminacrine + Cetrimide', 'Combo', 'Morepen', 'Dermatology', 'Cream / Ointment', '20g Tube', 'Tube', 'Tube', 1, '3004', 12, 68, 46, 63, 'OTC', 15],
  ['MED-CRM-107', 'Lulican Cream 30g', 'Lulican', 'Luliconazole', '1%', 'Glenmark', 'Dermatology', 'Cream / Ointment', '30g Tube', 'Tube', 'Tube', 1, '3004', 12, 340, 232, 315, 'Schedule H', 12],
  ['MED-CRM-108', 'Quadriderm RF Cream 10g', 'Quadriderm', 'Beclomethasone + Clotrimazole + Neomycin', 'Combo', 'MSD', 'Dermatology', 'Cream / Ointment', '10g Tube', 'Tube', 'Tube', 1, '3004', 12, 145, 98, 134, 'Schedule H', 12],
  ['MED-CRM-109', 'Tenovate Cream 30g', 'Tenovate', 'Clobetasol Propionate', '0.05%', 'GSK', 'Dermatology', 'Cream / Ointment', '30g Tube', 'Tube', 'Tube', 1, '3004', 12, 112, 76, 104, 'Schedule H', 12],
  ['MED-CRM-110', 'Clindac-A Gel 20g', 'Clindac-A', 'Clindamycin Phosphate', '1%', 'Galderma', 'Dermatology', 'Gel', '20g Tube', 'Tube', 'Tube', 1, '3004', 12, 232, 160, 216, 'Schedule H', 10],
  ['MED-CRM-111', 'Adapalene 0.1% Gel 15g', 'Adaferin', 'Adapalene', '0.1%', 'Galderma', 'Dermatology', 'Gel', '15g Tube', 'Tube', 'Tube', 1, '3004', 12, 315, 218, 294, 'Schedule H', 8],
  ['MED-CRM-112', 'Lacto Calamine Lotion 120ml', 'Lacto Calamine', 'Kaolin + Zinc Oxide', 'Combo', 'Piramal', 'Dermatology', 'Cream / Ointment', '120ml Bottle', 'Bottle', 'Bottle', 1, '3304', 18, 265, 188, 248, 'OTC', 12],
  ['MED-CRM-113', 'Caladryl Lotion 125ml', 'Caladryl', 'Calamine + Diphenhydramine', 'Combo', 'Piramal', 'Dermatology', 'Cream / Ointment', '125ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 92, 62, 85, 'OTC', 12],
  ['MED-CRM-114', 'Candid Cream 50g', 'Candid', 'Clotrimazole', '1%', 'Glenmark', 'Dermatology', 'Cream / Ointment', '50g Tube', 'Tube', 'Tube', 1, '3004', 12, 148, 100, 138, 'Schedule H', 15],
  ['MED-CRM-115', 'Silvex Silver Sulfadiazine 25g', 'Silverex', 'Silver Sulfadiazine + Chlorhexidine', '1%', 'Sun Pharma', 'Dermatology', 'Cream / Ointment', '25g Tube', 'Tube', 'Tube', 1, '3004', 12, 118, 80, 110, 'Schedule H', 15],
  ['MED-CRM-116', 'Boroline Antiseptic Cream 40g', 'Boroline', 'Boric Acid + Zinc Oxide', 'Combo', 'GD Pharma', 'OTC / General', 'Cream / Ointment', '40g Tube', 'Tube', 'Tube', 1, '3004', 12, 46, 32, 43, 'OTC', 20],

  // ---- INHALERS & RESPULES ----
  ['MED-INH-101', 'Foracort 200 Inhaler', 'Foracort', 'Budesonide + Formoterol', '200mcg + 6mcg', 'Cipla', 'Respiratory', 'Inhaler', '120 MDI Doses', 'Inhaler', 'Inhaler', 1, '3004', 12, 412, 286, 385, 'Schedule H', 8],
  ['MED-INH-102', 'Seroflo 250 Inhaler', 'Seroflo', 'Fluticasone + Salmeterol', '250mcg + 25mcg', 'Cipla', 'Respiratory', 'Inhaler', '120 MDI Doses', 'Inhaler', 'Inhaler', 1, '3004', 12, 645, 452, 605, 'Schedule H', 6],
  ['MED-INH-103', 'Duolin Inhaler', 'Duolin', 'Ipratropium + Levosalbutamol', '20mcg + 50mcg', 'Cipla', 'Respiratory', 'Inhaler', '200 MDI Doses', 'Inhaler', 'Inhaler', 1, '3004', 12, 298, 208, 278, 'Schedule H', 8],
  ['MED-INH-104', 'Duolin Respules 2.5ml', 'Duolin', 'Ipratropium + Levosalbutamol', '2.5ml Respule', 'Cipla', 'Respiratory', 'Inhaler', '5 Respules / Strip', 'Respule', 'Strip', 5, '3004', 12, 165, 112, 152, 'Schedule H', 15],
  ['MED-INH-105', 'Budecort 0.5mg Respules', 'Budecort', 'Budesonide', '0.5mg / 2ml', 'Cipla', 'Respiratory', 'Inhaler', '5 Respules / Strip', 'Respule', 'Strip', 5, '3004', 12, 128, 86, 118, 'Schedule H', 15],
  ['MED-INH-106', 'Levolin 0.63mg Respules', 'Levolin', 'Levosalbutamol', '0.63mg / 2.5ml', 'Cipla', 'Respiratory', 'Inhaler', '5 Respules / Strip', 'Respule', 'Strip', 5, '3004', 12, 82, 56, 76, 'Schedule H', 15],
  ['MED-INH-107', 'Tiova Rotacap 18mcg', 'Tiova', 'Tiotropium Bromide', '18mcg', 'Cipla', 'Respiratory', 'Inhaler', '15 Rotacaps / Bottle', 'Rotacap', 'Bottle', 15, '3004', 12, 398, 278, 372, 'Schedule H', 10],
  ['MED-INH-108', 'Rotahaler Device', 'Rotahaler', 'Dry Powder Inhaler Device', 'Standard', 'Cipla', 'Respiratory', 'Other', '1 Device', 'Unit', 'Unit', 1, '9019', 12, 185, 130, 172, 'OTC', 8],

  // ---- POWDERS / SACHETS / ELECTROLYTES ----
  ['MED-PWD-101', 'Electral ORS Powder 21.8g', 'Electral', 'Oral Rehydration Salts (WHO)', '21.8g Sachet', 'FDC', 'OTC / General', 'Powder', '21.8g Sachet', 'Sachet', 'Sachet', 1, '3004', 12, 22, 15, 20.5, 'OTC', 40],
  ['MED-PWD-102', 'Electral Tetra Pack 200ml', 'Electral', 'Oral Rehydration Ready Drink', '200ml', 'FDC', 'OTC / General', 'Powder', '200ml Pack', 'Pack', 'Pack', 1, '2202', 12, 32, 23, 30, 'OTC', 30],
  ['MED-PWD-103', 'ENO Regular Sachet 5g', 'ENO', 'Sodium Bicarbonate + Citric Acid', '5g Sachet', 'Haleon', 'Antacid / Gastro', 'Powder', '5g Sachet', 'Sachet', 'Sachet', 1, '3004', 12, 10, 7.2, 9.5, 'OTC', 50],
  ['MED-PWD-104', 'ENO Lemon Bottle 100g', 'ENO', 'Fruit Salt', '100g Bottle', 'Haleon', 'Antacid / Gastro', 'Powder', '100g Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 118, 86, 112, 'OTC', 15],
  ['MED-PWD-105', 'Econorm Sachet 250mg', 'Econorm', 'Saccharomyces boulardii', '250mg', 'Dr. Reddys', 'Pediatric', 'Powder', '1 Sachet', 'Sachet', 'Sachet', 1, '3004', 12, 48, 33, 44, 'OTC', 20],
  ['MED-PWD-106', 'Isabgol Husk Powder 100g', 'Sat-Isabgol', 'Psyllium Husk', '100g', 'Sidhpur', 'Antacid / Gastro', 'Powder', '100g Pack', 'Pack', 'Pack', 1, '1211', 5, 132, 92, 124, 'OTC', 15],
  ['MED-PWD-107', 'Protinex Original Tin 400g', 'Protinex', 'Hydrolysed Milk Protein', '400g', 'Danone', 'Vitamin / Supplement', 'Powder', '400g Tin', 'Tin', 'Tin', 1, '2106', 18, 640, 480, 610, 'OTC', 8],
  ['MED-PWD-108', 'Ensure Vanilla Refill 400g', 'Ensure', 'Complete Balanced Nutrition', '400g', 'Abbott', 'Vitamin / Supplement', 'Powder', '400g Box', 'Box', 'Box', 1, '2106', 18, 745, 560, 710, 'OTC', 6],
  ['MED-PWD-109', 'Glucon-D Orange 500g', 'Glucon-D', 'Glucose + Vitamin D + Calcium', '500g', 'Zydus Wellness', 'OTC / General', 'Powder', '500g Pack', 'Pack', 'Pack', 1, '1702', 18, 178, 132, 168, 'OTC', 12],
  ['MED-PWD-110', 'Abzorb Dusting Powder 100g', 'Abzorb', 'Clotrimazole', '1%', 'Sun Pharma', 'Dermatology', 'Powder', '100g Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 152, 104, 142, 'OTC', 12],

  // ---- SURGICAL / DIAGNOSTIC / OTC DEVICES ----
  ['MED-OTH-101', 'OneTouch Select Plus Strips 50s', 'OneTouch', 'Blood Glucose Test Strips', '50 Strips', 'LifeScan', 'OTC / General', 'Other', '50 Strips / Box', 'Strip', 'Box', 50, '3822', 12, 1395, 1020, 1320, 'OTC', 50],
  ['MED-OTH-102', 'Accu-Chek Instant Glucometer', 'Accu-Chek', 'Blood Glucose Meter', '1 Unit', 'Roche', 'OTC / General', 'Other', '1 Kit', 'Unit', 'Unit', 1, '9027', 12, 1199, 860, 1120, 'OTC', 4],
  ['MED-OTH-103', 'Omron Digital Thermometer MC-246', 'Omron', 'Digital Thermometer', 'Standard', 'Omron', 'OTC / General', 'Other', '1 Piece', 'Unit', 'Unit', 1, '9025', 18, 299, 195, 275, 'OTC', 6],
  ['MED-OTH-104', 'Omron HEM-7120 BP Monitor', 'Omron', 'Automatic BP Monitor', 'Standard', 'Omron', 'OTC / General', 'Other', '1 Unit', 'Unit', 'Unit', 1, '9018', 12, 2499, 1780, 2320, 'OTC', 3],
  ['MED-OTH-105', 'Hansaplast Washproof Bandages 20s', 'Hansaplast', 'Adhesive Bandages', '20 Strips', 'Beiersdorf', 'OTC / General', 'Other', '20 Strips / Box', 'Strip', 'Box', 20, '3005', 12, 65, 42, 60, 'OTC', 40],
  ['MED-OTH-106', 'Crepe Bandage 10cm x 4m', 'Dyna', 'Elastic Crepe Bandage', '10cm', 'Dyna', 'OTC / General', 'Other', '1 Roll', 'Roll', 'Roll', 1, '3005', 12, 125, 76, 112, 'OTC', 12],
  ['MED-OTH-107', 'Absorbent Cotton Roll 100g', 'Ramco', 'Surgical Cotton', '100g', 'Ramco', 'OTC / General', 'Other', '100g Roll', 'Roll', 'Roll', 1, '3005', 5, 72, 46, 65, 'OTC', 15],
  ['MED-OTH-108', 'Sterile Gauze Swab 10cm x 10cm', 'Surgicare', 'Gauze Swab', '10 Pcs', 'Surgicare', 'OTC / General', 'Other', '10 Pcs / Pack', 'Piece', 'Pack', 10, '3005', 12, 58, 34, 52, 'OTC', 20],
  ['MED-OTH-109', 'Disposable Syringe 5ml (BD)', 'BD Emerald', 'Hypodermic Syringe', '5ml 24G', 'Becton Dickinson', 'Critical Care / IV Fluids', 'Other', '1 Piece', 'Piece', 'Piece', 1, '9018', 12, 12, 6.5, 10, 'OTC', 100],
  ['MED-OTH-110', 'IV Cannula 20G Pink (BD)', 'Venflon', 'IV Cannula', '20G', 'Becton Dickinson', 'Critical Care / IV Fluids', 'Other', '1 Piece', 'Piece', 'Piece', 1, '9018', 12, 110, 68, 98, 'OTC', 20],
  ['MED-OTH-111', 'Dettol Antiseptic Liquid 250ml', 'Dettol', 'Chloroxylenol', '4.8%', 'Reckitt', 'OTC / General', 'Other', '250ml Bottle', 'Bottle', 'Bottle', 1, '3808', 18, 168, 124, 158, 'OTC', 12],
  ['MED-OTH-112', 'Savlon Antiseptic Liquid 200ml', 'Savlon', 'Chlorhexidine + Cetrimide', 'Combo', 'ITC', 'OTC / General', 'Other', '200ml Bottle', 'Bottle', 'Bottle', 1, '3808', 18, 128, 92, 120, 'OTC', 12],
  ['MED-OTH-113', 'Prega News Pregnancy Kit', 'Prega News', 'HCG Urine Test Card', '1 Test', 'Mankind', 'Women Health', 'Other', '1 Kit', 'Unit', 'Unit', 1, '3822', 12, 60, 36, 55, 'OTC', 20],
  ['MED-OTH-114', 'Vicks VapoRub 50ml', 'Vicks', 'Camphor + Menthol + Eucalyptus', '50ml', 'Procter & Gamble', 'OTC / General', 'Other', '50ml Jar', 'Jar', 'Jar', 1, '3004', 12, 185, 132, 174, 'OTC', 15],
  ['MED-OTH-115', 'Strepsils Honey & Lemon 24s', 'Strepsils', 'Amylmetacresol + Dichlorobenzyl', '24 Lozenges', 'Reckitt', 'OTC / General', 'Other', '24 Lozenges / Box', 'Lozenge', 'Box', 24, '3004', 12, 110, 76, 102, 'OTC', 48],
  ['MED-OTH-116', '3-Ply Surgical Mask Pack 50s', 'CareMask', 'Disposable Face Mask', '50 Pcs', 'CarePlus', 'OTC / General', 'Other', '50 Masks / Box', 'Mask', 'Box', 50, '6307', 5, 180, 95, 150, 'OTC', 50],
  ['MED-OTH-117', 'Pulse Oximeter Fingertip', 'Dr. Trust', 'SpO2 Pulse Oximeter', 'Digital', 'Dr. Trust', 'OTC / General', 'Other', '1 Unit', 'Unit', 'Unit', 1, '9018', 12, 1299, 820, 1150, 'OTC', 4],
  ['MED-OTH-118', 'Betadine Gargle Mint 100ml', 'Betadine', 'Povidone Iodine', '2% w/v', 'Win-Medicare', 'Ophthalmic / ENT', 'Other', '100ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 215, 148, 200, 'OTC', 12],
  ['MED-OTH-119', 'Listerine Cool Mint 250ml', 'Listerine', 'Antiseptic Mouthwash', '250ml', 'Kenvue', 'OTC / General', 'Other', '250ml Bottle', 'Bottle', 'Bottle', 1, '3306', 18, 195, 142, 184, 'OTC', 10],
  ['MED-OTH-120', 'Hand Sanitizer Gel 500ml', 'Lifebuoy', 'Ethyl Alcohol 70%', '500ml', 'HUL', 'OTC / General', 'Gel', '500ml Pump', 'Bottle', 'Bottle', 1, '3808', 18, 250, 165, 225, 'OTC', 10],

  // ---- ADDITIONAL POPULAR INDIAN MEDICINES TO PASS 230+ ----
  ['MED-TAB-190', 'Aztor 40mg Tablet', 'Aztor', 'Atorvastatin', '40mg', 'Sun Pharma', 'Cardiac', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 295, 202, 274, 'Schedule H', 30],
  ['MED-TAB-191', 'Rozavel 20mg Tablet', 'Rozavel', 'Rosuvastatin', '20mg', 'Sun Pharma', 'Cardiac', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 310, 214, 288, 'Schedule H', 20],
  ['MED-TAB-192', 'Stamlo 5mg Tablet', 'Stamlo', 'Amlodipine', '5mg', 'Dr. Reddys', 'Cardiac', 'Tablet', '30 Tabs / Strip', 'Tablet', 'Strip', 30, '3004', 12, 108, 74, 100, 'Schedule H', 60],
  ['MED-TAB-193', 'Cardace 5mg Tablet', 'Cardace', 'Ramipril', '5mg', 'Sanofi', 'Cardiac', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 142, 98, 132, 'Schedule H', 30],
  ['MED-TAB-194', 'Glycomet 850 SR Tablet', 'Glycomet', 'Metformin', '850mg', 'USV', 'Antidiabetic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 62, 42, 58, 'Schedule G', 45],
  ['MED-TAB-195', 'Gemar 2mg Tablet', 'Gemar', 'Glimepiride', '2mg', 'Sun Pharma', 'Antidiabetic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 152, 104, 142, 'Schedule G', 30],
  ['MED-TAB-196', 'Ziten 20mg Tablet', 'Ziten', 'Teneligliptin', '20mg', 'Glenmark', 'Antidiabetic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 198, 136, 184, 'Schedule G', 30],
  ['MED-TAB-197', 'Rantac 300mg Tablet', 'Rantac', 'Ranitidine', '300mg', 'JB Chemicals', 'Antacid / Gastro', 'Tablet', '20 Tabs / Strip', 'Tablet', 'Strip', 20, '3004', 12, 48, 32, 44, 'Schedule H', 40],
  ['MED-TAB-198', 'Cyclopam Tablet', 'Cyclopam', 'Dicyclomine + Paracetamol', '20mg + 500mg', 'Indoco', 'Antacid / Gastro', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 46, 31, 43, 'Schedule H', 30],
  ['MED-TAB-199', 'Disprin Regular Tablet', 'Disprin', 'Aspirin', '325mg', 'Reckitt', 'Analgesic / Antipyretic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 14, 9.5, 13, 'OTC', 50],
  ['MED-TAB-200', 'Brufen 400mg Tablet', 'Brufen', 'Ibuprofen', '400mg', 'Abbott', 'Analgesic / Antipyretic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 24, 16, 22, 'Schedule H', 45],
  ['MED-TAB-201', 'Nicip Plus Tablet', 'Nicip', 'Nimesulide + Paracetamol', '100mg + 325mg', 'Cipla', 'Analgesic / Antipyretic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 58, 38, 54, 'Schedule H', 40],
  ['MED-TAB-202', 'Avil 25mg Tablet', 'Avil', 'Pheniramine Maleate', '25mg', 'Sanofi', 'Antiallergic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 11, 7.5, 10, 'Schedule H', 45],
  ['MED-TAB-203', 'Atarax 25mg Tablet', 'Atarax', 'Hydroxyzine', '25mg', 'Dr. Reddys', 'Antiallergic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 92, 62, 85, 'Schedule H', 30],
  ['MED-TAB-204', 'Doxofylline 400mg Tablet', 'Doxolin', 'Doxofylline', '400mg', 'Zydus', 'Respiratory', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 72, 48, 66, 'Schedule H', 20],
  ['MED-TAB-205', 'Deriphyllin Retard 150', 'Deriphyllin', 'Etofylline + Theophylline', '150mg', 'Zydus', 'Respiratory', 'Tablet', '30 Tabs / Strip', 'Tablet', 'Strip', 30, '3004', 12, 34, 23, 31, 'Schedule H', 60],
  ['MED-TAB-206', 'Medrol 4mg Tablet', 'Medrol', 'Methylprednisolone', '4mg', 'Pfizer', 'Hormonal / Steroid', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 68, 46, 63, 'Schedule H', 20],
  ['MED-TAB-207', 'Omnacortil 20mg Tablet', 'Omnacortil', 'Prednisolone', '20mg', 'Macleods', 'Hormonal / Steroid', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 24, 16, 22, 'Schedule H', 20],
  ['MED-TAB-208', 'Mebex 100mg Tablet', 'Mebex', 'Mebendazole', '100mg', 'Cipla', 'Antiparasitic', 'Tablet', '6 Tabs / Strip', 'Tablet', 'Strip', 6, '3004', 12, 22, 15, 20, 'Schedule H', 24],
  ['MED-TAB-209', 'Alerid 10mg Tablet', 'Alerid', 'Cetirizine', '10mg', 'Cipla', 'Antiallergic', 'Tablet', '10 Tabs / Strip', 'Tablet', 'Strip', 10, '3004', 12, 21, 14, 19.5, 'Schedule H', 50],
  ['MED-TAB-210', 'Stemetil MD 5mg Tablet', 'Stemetil', 'Prochlorperazine', '5mg', 'Abbott', 'Neuro / CNS', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 148, 102, 138, 'Schedule H', 30],
  ['MED-TAB-211', 'Cetzine 10mg Tablet', 'Cetzine', 'Cetirizine', '10mg', 'GSK', 'Antiallergic', 'Tablet', '15 Tabs / Strip', 'Tablet', 'Strip', 15, '3004', 12, 32, 21, 29.5, 'Schedule H', 45],
  ['MED-TAB-212', 'Neurokind-Plus NF Cap', 'Neurokind', 'Methylcobalamin + ALA + Pyridoxine', 'Combo', 'Mankind', 'Vitamin / Supplement', 'Capsule', '10 Caps / Strip', 'Capsule', 'Strip', 10, '3004', 12, 152, 102, 140, 'OTC', 30],
  ['MED-TAB-213', 'Fefol-Z Capsule', 'Fefol-Z', 'Carbonyl Iron + Zinc + Folic', 'Combo', 'GSK', 'Vitamin / Supplement', 'Capsule', '15 Caps / Strip', 'Capsule', 'Strip', 15, '3004', 12, 118, 80, 110, 'OTC', 30],
  ['MED-TAB-214', 'Lulifin Lotion 30ml', 'Lulifin', 'Luliconazole', '1% w/v', 'Sun Pharma', 'Dermatology', 'Cream / Ointment', '30ml Bottle', 'Bottle', 'Bottle', 1, '3004', 12, 320, 220, 298, 'Schedule H', 10],
];

export function getExtendedMedicineCatalog(): MedicineInput[] {
  const candidates = [
    path.resolve(process.cwd(), 'prisma', 'seeds', 'medicines-catalog.json'),
    path.resolve(process.cwd(), 'backend', 'prisma', 'seeds', 'medicines-catalog.json'),
  ];
  const basePath = candidates.find((p) => fs.existsSync(p));
  if (!basePath) {
    throw new Error(
      `Could not locate medicines-catalog.json. Checked: ${candidates.join(', ')}`,
    );
  }
  const rawBase = JSON.parse(fs.readFileSync(basePath, 'utf-8')) as unknown[];
  const baseItems = rawBase.map((row, idx) => {
    const parsed = medicineSchema.safeParse(row);
    if (!parsed.success) {
      throw new Error(
        `Invalid base medicine at index ${idx}: ${parsed.error.message}`,
      );
    }
    return parsed.data;
  });

  const seenCodes = new Set(baseItems.map((m) => m.code.toUpperCase()));
  const extraItems: MedicineInput[] = [];

  for (let i = 0; i < EXTRA_MEDICINES.length; i += 1) {
    const tuple = EXTRA_MEDICINES[i]!;
    const [
      code,
      name,
      brandName,
      genericSalt,
      strength,
      manufacturer,
      category,
      dosageForm,
      packing,
      baseUnit,
      sellingUnit,
      conversionFactor,
      hsn,
      gstRate,
      mrp,
      defaultPurchasePrice,
      defaultSellingPrice,
      scheduleClass,
      minStockLevel,
    ] = tuple;

    if (seenCodes.has(code.toUpperCase())) continue;
    seenCodes.add(code.toUpperCase());

    const barcode = `8909100${String(100001 + i).padStart(6, '0')}`;
    const parsed = medicineSchema.safeParse({
      code,
      name,
      brandName,
      genericSalt,
      strength,
      manufacturer,
      category,
      dosageForm,
      packing,
      baseUnit,
      sellingUnit,
      conversionFactor,
      hsn,
      gstRate,
      mrp,
      defaultPurchasePrice,
      defaultSellingPrice,
      barcode,
      scheduleClass,
      minStockLevel,
    });

    if (!parsed.success) {
      throw new Error(`Invalid extended medicine ${code}: ${parsed.error.message}`);
    }
    extraItems.push(parsed.data);
  }

  return [...baseItems, ...extraItems];
}
