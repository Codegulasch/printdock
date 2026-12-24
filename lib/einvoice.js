// E-Rechnung im Format UN/CEFACT CII (EN 16931).
//   profile 'zugferd'   → Factur-X/ZUGFeRD 2.x Profil EN 16931 (eingebettet ins PDF/A-3)
//   profile 'xrechnung' → XRechnung 3.0 (CII-Syntax), reine XML-Datei für Behörden/B2B
//
// Eingabe ist ein festgeschriebener Beleg aus lib/invoices.js (Beträge in Euro, auf Cent gerundet).
// Stornorechnungen sind Gutschriften (TypeCode 381) – Beträge stehen dort wie im EN 16931 vorgesehen positiv.

const GUIDELINE = {
  zugferd: 'urn:cen.eu:en16931:2017',
  xrechnung: 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0',
};

const x = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const amt = (n) => (Math.round(Number(n || 0) * 100) / 100).toFixed(2);
const price = (n) => (Math.round(Number(n || 0) * 10000) / 10000).toFixed(4);
const qty = (n) => Number(n || 0).toFixed(4).replace(/\.?0+$/, '') || '0';
const d102 = (iso) => String(iso || '').slice(0, 10).replace(/-/g, '');
const dt = (iso) => `<udt:DateTimeString format="102">${d102(iso)}</udt:DateTimeString>`;

function taxCategory(inv) {
  return inv.seller.smallBusiness ? 'E' : 'S';
}

function address(a = {}) {
  return `<ram:PostalTradeAddress>
          ${a.zip ? `<ram:PostcodeCode>${x(a.zip)}</ram:PostcodeCode>` : ''}
          ${a.street ? `<ram:LineOne>${x(a.street)}</ram:LineOne>` : ''}
          ${a.street2 ? `<ram:LineTwo>${x(a.street2)}</ram:LineTwo>` : ''}
          ${a.city ? `<ram:CityName>${x(a.city)}</ram:CityName>` : ''}
          <ram:CountryID>${x((a.country || 'DE').toUpperCase())}</ram:CountryID>
        </ram:PostalTradeAddress>`;
}

/** CII-XML für einen Beleg */
function buildCII(inv, profile = 'zugferd') {
  const s = inv.seller;
  const b = inv.buyer;
  const cat = taxCategory(inv);
  const exemption = cat === 'E' ? '<ram:ExemptionReason>Kein Ausweis von Umsatzsteuer, da Kleinunternehmer gemäß § 19 UStG</ram:ExemptionReason>' : '';
  const lines = inv.lines.map((l, i) => {
    const rate = cat === 'E' ? 0 : l.taxRate;
    // Preis nie negativ (BR-27): Abzüge als negative Menge; Preis = Zeilennetto / Menge (4 Nachkommastellen)
    const q = l.net < 0 ? -Math.abs(l.qty) : Math.abs(l.qty);
    const unitNet = q ? Math.abs(l.net / q) : 0;
    return `
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>${i + 1}</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct>${l.sku ? `<ram:SellerAssignedID>${x(l.sku)}</ram:SellerAssignedID>` : ''}<ram:Name>${x(l.title)}</ram:Name>${l.detail ? `<ram:Description>${x(l.detail)}</ram:Description>` : ''}</ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>
        <ram:NetPriceProductTradePrice><ram:ChargeAmount>${price(unitNet)}</ram:ChargeAmount></ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="${x(l.unitCode || 'H87')}">${qty(q)}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>${cat}</ram:CategoryCode><ram:RateApplicablePercent>${amt(rate)}</ram:RateApplicablePercent></ram:ApplicableTradeTax>
        <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${amt(l.net)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>`;
  }).join('');
  const taxes = inv.totals.byRate.map((r) => `
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>${amt(r.tax)}</ram:CalculatedAmount>
        <ram:TypeCode>VAT</ram:TypeCode>
        ${cat === 'E' ? exemption : ''}
        <ram:BasisAmount>${amt(r.net)}</ram:BasisAmount>
        <ram:CategoryCode>${cat}</ram:CategoryCode>
        ${cat === 'E' ? '<ram:ExemptionReasonCode>VATEX-EU-O</ram:ExemptionReasonCode>' : ''}
        <ram:RateApplicablePercent>${amt(cat === 'E' ? 0 : r.rate)}</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>`).join('');
  const sellerTax = [
    s.vatId ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${x(s.vatId)}</ram:ID></ram:SpecifiedTaxRegistration>` : '',
    s.taxNo ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="FC">${x(s.taxNo)}</ram:ID></ram:SpecifiedTaxRegistration>` : '',
  ].join('');
  const xr = profile === 'xrechnung';
  const sellerContact = (xr || s.email || s.phone) ? `<ram:DefinedTradeContact>
          <ram:PersonName>${x(s.contact || s.name)}</ram:PersonName>
          ${s.phone || xr ? `<ram:TelephoneUniversalCommunication><ram:CompleteNumber>${x(s.phone || '-')}</ram:CompleteNumber></ram:TelephoneUniversalCommunication>` : ''}
          ${s.email ? `<ram:EmailURIUniversalCommunication><ram:URIID>${x(s.email)}</ram:URIID></ram:EmailURIUniversalCommunication>` : ''}
        </ram:DefinedTradeContact>` : '';
  const sellerUri = s.email ? `<ram:URIUniversalCommunication><ram:URIID schemeID="EM">${x(s.email)}</ram:URIID></ram:URIUniversalCommunication>` : '';
  const buyerUri = b.email ? `<ram:URIUniversalCommunication><ram:URIID schemeID="EM">${x(b.email)}</ram:URIID></ram:URIUniversalCommunication>` : '';
  const payment = s.iban ? `<ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${x(s.iban.replace(/\s+/g, ''))}</ram:IBANID>${s.bankOwner ? `<ram:AccountName>${x(s.bankOwner)}</ram:AccountName>` : ''}</ram:PayeePartyCreditorFinancialAccount>
        ${s.bic ? `<ram:PayeeSpecifiedCreditorFinancialInstitution><ram:BICID>${x(s.bic)}</ram:BICID></ram:PayeeSpecifiedCreditorFinancialInstitution>` : ''}
      </ram:SpecifiedTradeSettlementPaymentMeans>` : `<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>${inv.paid ? '68' : '1'}</ram:TypeCode>${inv.paymentInfo ? `<ram:Information>${x(inv.paymentInfo)}</ram:Information>` : ''}</ram:SpecifiedTradeSettlementPaymentMeans>`;
  const notes = [
    cat === 'E' ? 'Kein Ausweis von Umsatzsteuer, da Kleinunternehmer gemäß § 19 UStG.' : '',
    inv.type === 'storno' ? `Stornorechnung zu Rechnung ${inv.refNumber}` : '',
    inv.note || '',
  ].filter(Boolean).map((n) => `<ram:IncludedNote><ram:Content>${x(n)}</ram:Content></ram:IncludedNote>`).join('');
  const due = inv.dueDate ? `<ram:SpecifiedTradePaymentTerms>${inv.paymentTerms ? `<ram:Description>${x(inv.paymentTerms)}</ram:Description>` : ''}<ram:DueDateDateTime>${dt(inv.dueDate)}</ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>`
    : inv.paymentTerms ? `<ram:SpecifiedTradePaymentTerms><ram:Description>${x(inv.paymentTerms)}</ram:Description></ram:SpecifiedTradePaymentTerms>` : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    ${xr ? '<ram:BusinessProcessSpecifiedDocumentContextParameter><ram:ID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</ram:ID></ram:BusinessProcessSpecifiedDocumentContextParameter>' : ''}
    <ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>${GUIDELINE[profile]}</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>${x(inv.number)}</ram:ID>
    <ram:TypeCode>${inv.type === 'storno' ? '381' : '380'}</ram:TypeCode>
    <ram:IssueDateTime>${dt(inv.date)}</ram:IssueDateTime>
    ${notes}
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>${lines}
    <ram:ApplicableHeaderTradeAgreement>
      <ram:BuyerReference>${x(inv.buyerReference || inv.source?.extNumber || inv.number)}</ram:BuyerReference>
      <ram:SellerTradeParty>
        <ram:Name>${x(s.name)}</ram:Name>
        ${sellerContact}
        ${address(s)}
        ${sellerUri}
        ${sellerTax}
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>${x(b.company || b.name)}</ram:Name>
        ${b.company && b.name ? `<ram:DefinedTradeContact><ram:PersonName>${x(b.name)}</ram:PersonName></ram:DefinedTradeContact>` : ''}
        ${address(b)}
        ${buyerUri}
        ${b.vatId ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${x(b.vatId)}</ram:ID></ram:SpecifiedTaxRegistration>` : ''}
      </ram:BuyerTradeParty>
      ${inv.source?.extNumber ? `<ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>${x(inv.source.extNumber)}</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>` : ''}
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeDelivery>
      <ram:ActualDeliverySupplyChainEvent><ram:OccurrenceDateTime>${dt(inv.serviceDate || inv.date)}</ram:OccurrenceDateTime></ram:ActualDeliverySupplyChainEvent>
    </ram:ApplicableHeaderTradeDelivery>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>${x(inv.currency || 'EUR')}</ram:InvoiceCurrencyCode>
      ${payment}${taxes}
      ${due}
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>${amt(inv.totals.net)}</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>${amt(inv.totals.net)}</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="${x(inv.currency || 'EUR')}">${amt(inv.totals.tax)}</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>${amt(inv.totals.gross)}</ram:GrandTotalAmount>
        <ram:TotalPrepaidAmount>${amt(inv.paid ? inv.totals.gross : 0)}</ram:TotalPrepaidAmount>
        <ram:DuePayableAmount>${amt(inv.paid ? 0 : inv.totals.gross)}</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
      ${inv.type === 'storno' && inv.refNumber ? `<ram:InvoiceReferencedDocument><ram:IssuerAssignedID>${x(inv.refNumber)}</ram:IssuerAssignedID>${inv.refDate ? `<ram:FormattedIssueDateTime><qdt:DateTimeString format="102">${d102(inv.refDate)}</qdt:DateTimeString></ram:FormattedIssueDateTime>` : ''}</ram:InvoiceReferencedDocument>` : ''}
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
`.replace(/\n\s*\n/g, '\n');
}

module.exports = { buildCII, GUIDELINE };
