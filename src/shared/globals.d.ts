// Static type declarations for external DoL / SugarCube / ModLoader globals.
// Used only by jsconfig.json (checkJs); never bundled by scripts/build.py.

interface Window {
    SugarCube?: any;
    modUtils?: any;
    idb?: any;
    DoLSave?: any;
    LZString?: any;
    StartConfig?: any;
    jQuery?: any;
    TimeHandle?: any;
    iMod?: any;
    DolAutoBackup?: any;
    AutoBackup2Backup?: any;
    AutoBackup2Rewind?: any;
    AdvancedBackup?: {
        mapping?: {
            register?: (spec: {
                modId: string;
                modName: string;
                indexedDB: string[];
                localStorage: string[];
            }) => unknown;
        };
    };
    abBootError?: string;
    closeOverlay?: () => void;
    maplebirch?: any;
}

declare var SugarCube: any;
declare var LZString: any;
declare var DoLSave: any;
declare var StartConfig: any;
declare var State: any;
declare var Engine: any;
declare var Config: any;
declare var Save: any;
declare var Story: any;
declare var storage: any;
declare var idb: any;
declare var ClothesItem: any;
declare var Float16Array: any;
