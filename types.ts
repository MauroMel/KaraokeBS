
export enum RequestStatus {
  IN_ATTESA = "IN_ATTESA",
  PROSSIMO = "PROSSIMO",
  SUL_PALCO = "SUL_PALCO"
}

export interface KaraokeEvent {
  id: string;
  name: string;
  eventCode: string;
  isActive: boolean;
  createdAt: any;
  songMinutes: number;
  minTimeBetweenRequests?: number;
  race?: KaraokeRace;
}

export interface SongRequest {
  id: string;
  nickname: string;
  songTitle: string;
  keyShift: number;
  status: RequestStatus;
  createdAt: any;
  deviceId?: string;
  arrivalOrder?: number;
  performanceOrder?: number;
  voteCount?: number;
  voteAverage?: number;
  linkedSongId?: string | null;
  voteRound?: number;
}

export type RacePhase = 'SETUP' | 'VOTING' | 'CLOSED';

export interface KaraokeRace {
  phase: RacePhase;
  activeRequestId: string | null;
  revision: number;
  updatedAt?: any;
}
