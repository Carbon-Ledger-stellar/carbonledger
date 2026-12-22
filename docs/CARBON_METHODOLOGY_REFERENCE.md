# Carbon Methodology Reference

> **Terminology:** [methodology](GLOSSARY.md#methodology), [methodology score](GLOSSARY.md#methodology-score), [additionality](GLOSSARY.md#additionality), [baseline](GLOSSARY.md#baseline), [leakage](GLOSSARY.md#leakage), [permanence](GLOSSARY.md#permanence), [MRV](GLOSSARY.md#mrv-monitoring-reporting-and-verification). See the [Glossary](GLOSSARY.md) for all terms.

## Overview
This document defines the methodology scoring system for carbon credit projects and provides a reference for supported carbon accounting methodologies, their scoring criteria, and how they map to CarbonLedger contract parameters.

---

## Supported Methodologies

| Code | Standard | Full Name | Project Type | Official Document | Version Cited |
|------|----------|-----------|--------------|-------------------|---------------|
| `GS-VER` | Gold Standard | Gold Standard Verified Emission Reductions | Renewable energy, cookstoves, water | <a href="https://globalgoals.goldstandard.org/101-par-principles-requirements/" target="_blank" rel="noopener noreferrer">GS4GG Principles &amp; Requirements</a> | v2.1 |
| `VCS-REDD+` | Verra VCS | Verified Carbon Standard — REDD+ | Forest protection / avoided deforestation | <a href="https://verra.org/programs/verified-carbon-standard/" target="_blank" rel="noopener noreferrer">VCS Program</a> | VCS Standard v4.7 ¹ |
| `ACM0002` | CDM (UNFCCC) | Grid-connected electricity generation from renewable sources | Solar, wind, hydro | <a href="https://cdm.unfccc.int/methodologies/DB/XB1TX7TAZ6SLWM9B7BC67THHVD16JV" target="_blank" rel="noopener noreferrer">ACM0002</a> | v22.0 |
| `VM0007` | Verra VCS | REDD+ Methodology Framework (REDD-MF) | Reducing deforestation and degradation | <a href="https://verra.org/methodologies/vm0007-redd-methodology-framework-redd-mf-v1-6/" target="_blank" rel="noopener noreferrer">VM0007</a> | v1.6 ¹ ² |
| `VM0042` | Verra VCS | Improved Agricultural Land Management | Soil carbon sequestration | <a href="https://verra.org/methodologies/vm0042-methodology-for-improved-agricultural-land-management-v2-1/" target="_blank" rel="noopener noreferrer">VM0042</a> | v2.1 ¹ |
| `GS-TPDDTEC` | Gold Standard | Reduced Emissions from Cooking and Heating (RECH), formerly TPDDTEC | Efficient cookstoves | <a href="https://globalgoals.goldstandard.org/407-ee-ics-technologies-and-practices-to-displace-decentrilized-thermal-energy-tpddtec-consumption/" target="_blank" rel="noopener noreferrer">RECH (formerly TPDDTEC)</a> | v5.1 |
| `CAR-FOREST` | Climate Action Reserve | U.S. Forest Protocol | Reforestation / improved forest management | <a href="https://www.climateactionreserve.org/how/protocols/ncs/forest/" target="_blank" rel="noopener noreferrer">U.S. Forest Protocol</a> | v5.1 |
| `ACR-WETLAND` | ACR (formerly American Carbon Registry) | Restoration of Pocosin Wetlands | Wetland restoration | <a href="https://acrcarbon.org/methodology/restoration-of-pocosin-wetlands/" target="_blank" rel="noopener noreferrer">Restoration of Pocosin Wetlands</a> | v1.0 |

¹ Verra's site blocks automated fetches, so the CI link checker accepts HTTP 403 from verra.org. Confirm Verra versions by hand when you review this document.
² VM0007 was made inactive by Verra and replaced by VM0048. It is listed only for projects registered under it.

### Governing Program Standards

Each methodology above is applied under its program's overarching rules. Versions are those in force when this document was last checked.

| Program | Governing Document | Version Cited |
|---------|--------------------|---------------|
| Verra Verified Carbon Standard (VCS) | <a href="https://verra.org/programs/verified-carbon-standard/" target="_blank" rel="noopener noreferrer">VCS Program Details</a> | VCS Standard v4.7 ¹ |
| Gold Standard for the Global Goals (GS4GG) | <a href="https://globalgoals.goldstandard.org/101-par-principles-requirements/" target="_blank" rel="noopener noreferrer">Principles &amp; Requirements</a> | v2.1 |
| ACR | <a href="https://acrcarbon.org/acr-program/acr-standard/" target="_blank" rel="noopener noreferrer">The ACR Standard</a> | v8.0 |
| Climate Action Reserve | <a href="https://www.climateactionreserve.org/how/protocols/" target="_blank" rel="noopener noreferrer">Reserve Offset Protocols</a> | Per protocol (see table above) |
| Clean Development Mechanism (UNFCCC) | <a href="https://cdm.unfccc.int/methodologies/PAmethodologies/approved" target="_blank" rel="noopener noreferrer">Approved CDM Methodologies</a> | Per methodology (see table above) |

**Links last checked:** December 18, 2026.

**Link conventions:** links in this document are written as HTML anchors with `target="_blank" rel="noopener noreferrer"`, so they open in a new tab when the docs are rendered on the web. GitHub's own Markdown view strips `target` and opens them in the same tab. The `Docs Link Check` workflow ([`.github/workflows/docs-link-check.yml`](../.github/workflows/docs-link-check.yml)) checks every link on each pull request that touches this file, and again weekly.

When a standard publishes a new version, update the **Version Cited** column and the "Links last checked" date together.

The `methodology` field in contracts accepts any non-empty string up to 64 characters. The values above are the recommended canonical codes.

---

## Methodology Score

### Purpose
The methodology score ensures that only high-quality carbon projects receive credits. Projects must meet a minimum score threshold to be eligible for credit minting.

### Minimum Score Requirement
