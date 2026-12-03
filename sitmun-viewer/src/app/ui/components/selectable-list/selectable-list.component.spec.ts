import { NgOptimizedImage } from '@angular/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatListModule } from '@angular/material/list';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';

import {
  TranslatePipe,
  TranslateService,
  provideTranslateService
} from '@ngx-translate/core';

import { SelectableListComponent } from './selectable-list.component';

describe('SelectableListComponent', () => {
  let fixture: ComponentFixture<SelectableListComponent>;
  let component: SelectableListComponent;

  const territories = [
    { id: 1, name: 'Montseny' },
    { id: 2, name: 'Garraf' }
  ];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [SelectableListComponent],
      imports: [
        TranslatePipe,
        NgOptimizedImage,
        FormsModule,
        MatButtonModule,
        MatCardModule,
        MatFormFieldModule,
        MatIconModule,
        MatInputModule,
        MatListModule,
        NoopAnimationsModule
      ],
      providers: [provideTranslateService()]
    }).compileComponents();

    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
      'territory.openInformation': 'Information about {{name}}'
    });
    translate.use('en');

    fixture = TestBed.createComponent(SelectableListComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('items', [{ items: territories }]);
    fixture.componentRef.setInput('nameProperty', 'name');
  });

  const infoButtons = (): HTMLButtonElement[] =>
    Array.from(
      fixture.nativeElement.querySelectorAll('button.item-info-button')
    );

  it('renders no information buttons without itemInfoLabelKey', () => {
    fixture.detectChanges();
    expect(infoButtons()).toHaveLength(0);
  });

  it('labels one information button per item with the item name', () => {
    fixture.componentRef.setInput(
      'itemInfoLabelKey',
      'territory.openInformation'
    );
    fixture.detectChanges();

    expect(infoButtons().map((b) => b.getAttribute('aria-label'))).toEqual([
      'Information about Montseny',
      'Information about Garraf'
    ]);
  });

  it('emits itemInfoClicked and not itemClicked when the information button is clicked', () => {
    fixture.componentRef.setInput(
      'itemInfoLabelKey',
      'territory.openInformation'
    );
    fixture.detectChanges();
    const info = jest.fn();
    const selected = jest.fn();
    component.itemInfoClicked.subscribe(info);
    component.itemClicked.subscribe(selected);

    infoButtons()[1].click();

    expect(info).toHaveBeenCalledWith(territories[1]);
    expect(selected).not.toHaveBeenCalled();
  });

  it('still emits itemClicked when the item itself is clicked', () => {
    fixture.componentRef.setInput(
      'itemInfoLabelKey',
      'territory.openInformation'
    );
    fixture.detectChanges();
    const selected = jest.fn();
    component.itemClicked.subscribe(selected);

    (fixture.nativeElement.querySelector('#item-1') as HTMLElement).click();

    expect(selected).toHaveBeenCalledWith(territories[0]);
  });
});
