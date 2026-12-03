import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Building2, Package, Navigation } from 'lucide-react';

export default function LocationMapView({
  donations = [],
  ngos = [],
  focusCity = '',
}) {
  const [selectedPin, setSelectedPin] = useState(null);
  const mapsKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const queryCity = focusCity || donations[0]?.locationCity || ngos[0]?.city || 'Bengaluru';

  return (
    <div className="rounded-3xl border border-line bg-paper p-5 shadow-card sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[2px] text-amberink">
            <Navigation className="h-3.5 w-3.5" />
            Community Location Explorer
          </p>
          <h3 className="mt-1 font-serif text-xl font-medium text-darkgreen">
            Nearby Donations &amp; Verified NGO Hubs
          </h3>
          <p className="text-[11px] text-ink/65">
            Displays city/locality hubs only. Exact street addresses for donors and beneficiaries remain private.
          </p>
        </div>
        <span className="rounded-full border border-line bg-cream px-3 py-1 text-[11px] font-medium text-ink/70">
          {mapsKey ? 'Google Maps API Active' : 'Interactive Coordinate Map (Set VITE_GOOGLE_MAPS_API_KEY for Google Maps embed)'}
        </span>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
        {/* Map Surface */}
        <div className="overflow-hidden rounded-2xl border border-line bg-cream/70">
          {mapsKey ? (
            <iframe
              title="NEEDNEST Community Map"
              width="100%"
              height="320"
              style={{ border: 0 }}
              loading="lazy"
              allowFullScreen
              src={`https://www.google.com/maps/embed/v1/search?key=${encodeURIComponent(
                mapsKey
              )}&q=${encodeURIComponent(`${queryCity} community center`)}`}
            />
          ) : (
            <div className="relative h-[320px] w-full overflow-hidden bg-gradient-to-br from-mint/60 via-cream to-[#EFECE2] p-5">
              {/* Subtle grid lines */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-30"
                style={{
                  backgroundImage:
                    'linear-gradient(to right, #75A98B 1px, transparent 1px), linear-gradient(to bottom, #75A98B 1px, transparent 1px)',
                  backgroundSize: '40px 40px',
                }}
              />
              <div className="relative z-10 flex h-full flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-paper/95 px-3 py-1 text-[11px] font-semibold text-forest shadow-sm">
                    Showing {donations.length} donation(s) &amp; {ngos.length} NGO(s)
                  </span>
                </div>

                {/* Interactive City Clusters */}
                <div className="flex flex-wrap items-center justify-center gap-3 py-4">
                  {ngos.slice(0, 4).map((ngo) => (
                    <button
                      key={`ngo-${ngo.id}`}
                      type="button"
                      onClick={() => setSelectedPin({ type: 'ngo', data: ngo })}
                      className="inline-flex items-center gap-1.5 rounded-full border border-forest bg-forest px-3.5 py-2 text-xs font-semibold text-white shadow-card transition hover:scale-105"
                    >
                      <Building2 className="h-3.5 w-3.5 text-orange" />
                      <span>{ngo.city}: {ngo.name.split('(')[0].trim()}</span>
                    </button>
                  ))}

                  {donations.slice(0, 6).map((item) => (
                    <button
                      key={`don-${item.id}`}
                      type="button"
                      onClick={() => setSelectedPin({ type: 'donation', data: item })}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-paper px-3 py-1.5 text-xs font-medium text-darkgreen shadow-sm transition hover:border-forest hover:scale-105"
                    >
                      <MapPin className="h-3.5 w-3.5 text-amberink" />
                      <span>{item.locationArea}, {item.locationCity}</span>
                    </button>
                  ))}
                </div>

                <p className="text-[11px] text-ink/65">
                  Click any city pin to preview approximate location details and distance.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Pin Details Panel */}
        <div className="flex flex-col justify-between rounded-2xl border border-line bg-cream/55 p-5 text-xs">
          {selectedPin ? (
            <div>
              <span className="inline-block rounded-full bg-mint px-2.5 py-0.5 text-[10px] font-bold uppercase text-darkgreen">
                {selectedPin.type === 'ngo' ? 'Verified NGO Hub' : 'Available Donation'}
              </span>
              <h4 className="mt-2 font-serif text-xl font-medium text-darkgreen">
                {selectedPin.type === 'ngo' ? selectedPin.data.name : selectedPin.data.title}
              </h4>
              <p className="mt-1 text-ink/70">
                <MapPin className="mr-1 inline h-3.5 w-3.5 text-amberink" />
                {selectedPin.type === 'ngo'
                  ? selectedPin.data.city
                  : `${selectedPin.data.locationArea}, ${selectedPin.data.locationCity}`}
                {selectedPin.data.distanceKm !== undefined && selectedPin.data.distanceKm !== null
                  ? ` · ~${selectedPin.data.distanceKm} km away`
                  : ''}
              </p>
              {selectedPin.type === 'donation' ? (
                <p className="mt-2 text-forest font-semibold">
                  <Package className="mr-1 inline h-3.5 w-3.5" />
                  {selectedPin.data.quantityAvailable} {selectedPin.data.unit} available
                </p>
              ) : (
                <p className="mt-2 text-ink/75">{selectedPin.data.description}</p>
              )}
              <Link
                to={
                  selectedPin.type === 'ngo'
                    ? `/ngos/${selectedPin.data.id}`
                    : `/donations/${selectedPin.data.id}`
                }
                className="btn-primary mt-4 w-full justify-center py-2 text-xs"
              >
                Open Details
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="font-serif text-lg font-medium text-darkgreen">Location Highlights</p>
              <p className="leading-relaxed text-ink/75">
                Use the distance filter in the marketplace to narrow down donations within 10 km, 25 km, or 50 km of your city.
              </p>
              <div className="space-y-2 border-t border-line pt-3">
                {ngos.slice(0, 3).map((ngo) => (
                  <Link
                    key={ngo.id}
                    to={`/ngos/${ngo.id}`}
                    className="flex items-center justify-between rounded-xl bg-paper px-3 py-2 hover:bg-mint/35"
                  >
                    <span className="font-medium text-darkgreen truncate">{ngo.name}</span>
                    <span className="shrink-0 text-[11px] text-forest font-semibold">{ngo.city}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
