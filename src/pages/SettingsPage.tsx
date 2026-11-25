import React, { useEffect, useState } from "react";
import { Database, MapPin, RefreshCw, Save, Shield } from "lucide-react";
import { Button, Card, Input, useToast } from "../components/ui";
import {
  getStationLocation,
  saveStationLocation,
  seedDemoClients,
} from "../lib/api";

export function SettingsPage() {
  const { pushToast } = useToast();
  const [stationLocation, setStationLocation] = useState("");

  useEffect(() => {
    getStationLocation().then(setStationLocation);
  }, []);

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    const saved = await saveStationLocation(stationLocation);
    setStationLocation(saved);
    pushToast("success", `Updated station header to "FSAssist - ${saved}".`);
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-lg font-bold text-fg">
          Station Settings &amp; Local Database Management
        </h1>
        <p className="text-xs text-muted">
          100% Local-First Architecture — Zero Cloud Servers
        </p>
      </div>

      <Card className="space-y-3">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-accent" />
          <h2 className="font-display text-sm font-bold text-fg">
            Station Location
          </h2>
        </div>
        <p className="text-xs text-muted">
          Displayed in the top bar as{" "}
          <span className="font-semibold text-fg">
            FSAssist - {stationLocation || "Local Fire Station"}
          </span>
          .
        </p>
        <form
          onSubmit={handleSaveLocation}
          className="flex flex-wrap items-center gap-2"
        >
          <Input
            aria-label="Station Location"
            value={stationLocation}
            onChange={(e) => setStationLocation(e.target.value)}
            placeholder="e.g. Poblacion Fire Station"
            className="max-w-md"
          />
          <Button type="submit" size="sm">
            <Save className="h-3.5 w-3.5" />
            <span>Save Location</span>
          </Button>
        </form>
      </Card>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <Card className="space-y-3">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-accent" />
            <h2 className="font-display text-sm font-bold text-fg">
              Local SQLite Storage &amp; Demo Data
            </h2>
          </div>
          <p className="text-xs text-muted">
            All BFP inspection records, renewal history logs, and SMS audit
            trails are stored strictly in a local SQLite database file inside
            your station computer&apos;s application data directory.
          </p>
          <div>
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                const count = await seedDemoClients();
                pushToast(
                  "success",
                  `Loaded ${count} sample BFP station client records.`
                );
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Reload Sample BFP Station Records</span>
            </Button>
          </div>
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-success" />
            <h2 className="font-display text-sm font-bold text-fg">
              Data Privacy &amp; Offline Guarantee
            </h2>
          </div>
          <p className="text-xs text-muted">
            FSAssist never uploads business owner names, phone numbers, or FSIC
            certificates to external servers. SMS messages are transmitted
            directly through the station&apos;s own connected phone or USB GSM
            modem.
          </p>
        </Card>
      </div>
    </div>
  );
}
