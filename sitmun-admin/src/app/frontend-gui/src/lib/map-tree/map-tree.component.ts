import {Component, ElementRef, EventEmitter, Input, OnInit, Output, ViewChild, ChangeDetectionStrategy} from '@angular/core';

import jsonpath from 'jsonpath';
import {Observable} from 'rxjs';

export class TreeFlatNode {
  constructor(
    public name: string,
    public path: string,
    public level: number,
    public expandable: boolean,
  ) {}
}

export class TreeNode {
  constructor(
    public name: string,
    public path: string,
    public children: TreeNode[],
  ) {}
}

@Component({
    selector: 'app-map-tree',
    templateUrl: 'map-tree.component.html',
    styleUrls: ['map-tree.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class MapTreeComponent implements OnInit {
  @Output() emitNode: EventEmitter<any>;
  @Input() eventCreateTreeSubscription: Observable <any> ;
  @Input() loadDataButton: Observable <any> ;
  dataSource: TreeFlatNode[] = [];
  treeDataType = 'json';

  @Input() getAll: () => Observable<any>;
  @Input() allNewElements: any;
  @ViewChild('emptyItem') emptyItem: ElementRef;

  constructor() {
    this.emitNode = new EventEmitter();
  }

  ngOnInit() {
   this.getElements();
  }

  getElements(): void {
    this.getAll()
    .subscribe((parsedData) => {
      this.treeDataType = parsedData.dataType;
      this.processData(parsedData.data);
    });
  }

  levelAccessor = (node: TreeFlatNode) => node.level;

  hasChild = (_: number, node: TreeFlatNode) => node.expandable;

  processData(parsedData) {
    this.dataSource = this.flatten(this.convertToTree(parsedData, 'Root', parsedData).children, 0);
  }

  private flatten(nodes: TreeNode[], level: number): TreeFlatNode[] {
    return nodes.flatMap((node) => [
      new TreeFlatNode(node.name, node.path, level, node.children.length > 0),
      ...this.flatten(node.children, level + 1),
    ]);
  }

  convertToTree(obj: any, name: string, origData, path = ''): TreeNode {
    let result: TreeNode;
    if (typeof obj !== 'object' || obj === null) {
      let newPath = path;
      if (this.treeDataType === 'json') {
        const p: Array<Array<string | number>> = jsonpath.paths(
          origData,
          `$..${name.replace('[pos]', '[0]')}`
        );
        newPath = jsonpath.stringify(p[0]).replaceAll('[0]', '[pos]');
      } else if (this.treeDataType === 'xml') {
        newPath = path.replace('@/', '@');
      }
      result = { name: `${name}`, path: `${newPath}`, children: [] };
    } else if (Array.isArray(obj)) {
      result = {
        name,
        path,
        children: obj.map((item) =>
          this.convertToTree(item, `${name}[pos]`, origData, `${path}[pos]`)
        )
      };
    } else {
      result = {
        name,
        path,
        children: Object.entries(obj).map(([key, value]) =>
          this.convertToTree(value, key, origData, `${path}/${key}`)
        )
      };
    }
    return result;
  }

  onNodeClick(node) {
    this.emitNode.emit(node);
  }

}
