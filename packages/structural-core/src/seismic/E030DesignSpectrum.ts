import { e030Edition, type E030EditionId, type E030SeismicZone, type E030SoilProfile } from '@app-alba/peru-rne';

/** What the E.030 design spectrum of a site depends on. */
export interface E030SpectrumSite {
    /** The edition of E.030 the spectrum follows. */
    edition: E030EditionId;
    zone: E030SeismicZone;
    soilProfile: E030SoilProfile;
    vs30Mps?: number;
    useFactor: number;
    reductionFactor: number;
}

/**
 * The E.030 design spectrum of a site, Sa = ZUCS/R · g in m/s², with its parameters: one formula for the modal
 * spectrum and for the target of the time-history records (R = 1).
 */
export function e030DesignSpectralAcceleration(site: E030SpectrumSite) {
    const e030 = e030Edition(site.edition);
    const parameters = e030.hazard.siteParameters(site.zone, site.soilProfile, site.vs30Mps);
    if (
        parameters.soilFactor === null ||
        parameters.tpSeconds === null ||
        parameters.tlSeconds === null
    )
        throw new Error('El sitio requiere un análisis de respuesta de sitio (E.030).');
    const zoneFactor = e030.hazard.zoneFactor(site.zone),
        soilFactor = parameters.soilFactor,
        tp = parameters.tpSeconds,
        tl = parameters.tlSeconds;
    const sa = (period: number) =>
        e030.modalSpectral.spectralAcceleration(
            zoneFactor,
            site.useFactor,
            e030.hazard.amplificationFactor(period, tp, tl),
            soilFactor,
            site.reductionFactor,
        );
    return { sa, zoneFactor, soilFactor, tpSeconds: tp, tlSeconds: tl };
}

/** Gravity, m/s²: what a spectrum in g is scaled with. */
export const STANDARD_GRAVITY = 9.80665;

/**
 * The E.030 design spectrum as a function of period, as ETABS and SAP2000 take it: Sa/g at each period, every 0.02 s
 * and at its corners 0.2·TP, TP and TL, up to the longer of 2·TL and 6 s; past the last one they keep its value.
 */
export function e030SpectrumFunction(site: E030SpectrumSite): { periods: number[]; values: number[] } {
    const { sa, tpSeconds: tp, tlSeconds: tl } = e030DesignSpectralAcceleration(site);
    const end = Math.max(2 * tl, 6);
    const periods = [...new Set([...Array.from({ length: Math.round(end / 0.02) + 1 }, (_, index) => Math.round(index * 2) / 100), 0.2 * tp, tp, tl])].sort((a, b) => a - b);
    return { periods, values: periods.map(period => sa(period) / STANDARD_GRAVITY) };
}
