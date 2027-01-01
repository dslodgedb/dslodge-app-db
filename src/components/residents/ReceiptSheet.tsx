/** Dados da casa como aparecem no recibo da DRHE. */
const FACILITY = {
  AMIENS: { name: "Amiens St 47/48 Hostel", address: "Amiens St 47/48, D01 FN24, Dublin 1" },
  CONNOLLY: { name: "Connolly Lodge", address: "1-3 Buckingham Street Lower, Dublin, D01 AX06" },
} as const;

/** Recibo das Guidelines da DRHE: segunda folha do Check-In, no timbre da DRHE e com o texto do documento deles. */
export function ReceiptSheet({ lodgeCode, unit, resident, onLetterhead }: { lodgeCode: keyof typeof FACILITY; unit: string; resident: string; onLetterhead: () => void }) {
  const facility = FACILITY[lodgeCode];
  const signature = (label: string, name: string) => (
    <dl className="receipt-sign">
      <div><dt>{label}</dt><dd /></div>
      <div className="receipt-date"><dt>Date</dt><dd /></div>
      <div><dt>Print Name</dt><dd>{name}</dd></div>
    </dl>
  );
  return (
    <section className="receipt-sheet">
      <img src="/check-in/drhe-letterhead.jpg" alt="" role="img" onLoad={onLetterhead} onError={onLetterhead} />
      <div className="receipt-body">
        <h1>Emergency Accommodation Guidelines for Service Users</h1>
        <dl className="receipt-facility">
          <div><dt>Facility Name</dt><dd>{facility.name}</dd></div>
          <div><dt>Facility Address</dt><dd>{facility.address}</dd></div>
          <div><dt>Unit Number</dt><dd>{unit}</dd></div>
        </dl>
        <p>I acknowledge receipt of one copy of the DRHE Emergency Accommodation Guidelines for Services Users booklet.</p>
        {signature("Signed", resident)}
        {signature("Signed on behalf of Service", "")}
      </div>
    </section>
  );
}
