import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

import { firstValueFrom } from 'rxjs';

import { environment } from '@environments/environment';

import { SearchTypeSettings } from '../ui-options/task-ui-options-editor';

/** A role and a territory: whose view of the map a search type is checked as. */
export interface SearchTypeCheckPair {
  roleId: number;
  territoryId: number;
}

export interface SearchTypeCheckOption {
  id: number;
  name: string;
}

/** Why a type is left out or not checked: the request turned down, a code and an English reason. */
export interface SearchTypeCheckReason {
  request: string | null;
  code: string;
  message: string | null;
}

export interface SearchTypeCheckResult {
  state: 'sent' | 'left-out' | 'not-checked';
  reasons: SearchTypeCheckReason[];
  checkedAs: SearchTypeCheckPair | null;
  /** Of the task's role and territory pairs, how many reach the type's layer. */
  reach: { pairs: number; readable: number } | null;
}

export interface SearchTypeCheckReport {
  roles: SearchTypeCheckOption[];
  territories: SearchTypeCheckOption[];
  types: Record<string, SearchTypeCheckResult>;
}

/**
 * Asks the backend whether the viewer gets each search type, as the proxy would answer it for one
 * role of the task in one territory where the task is available. Unsaved settings are checked.
 */
@Injectable({ providedIn: 'root' })
export class SearchTypeCheckService {
  private readonly http = inject(HttpClient);

  check(taskId: number | null | undefined, types: Record<string, SearchTypeSettings>, as?: SearchTypeCheckPair | null): Promise<SearchTypeCheckReport> {
    return firstValueFrom(this.http.post<SearchTypeCheckReport>(`${environment.apiBaseURL}/api/search-types/check`, {
      taskId: taskId ?? null, types, as: as ?? null
    }));
  }
}
