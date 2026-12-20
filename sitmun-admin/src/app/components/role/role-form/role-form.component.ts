import {Component, ChangeDetectionStrategy} from '@angular/core';
import {UntypedFormControl, UntypedFormGroup, Validators} from '@angular/forms';
import {MatDialog} from '@angular/material/dialog';
import {ActivatedRoute, Router} from '@angular/router';

import {TranslateService} from '@ngx-translate/core';
import { firstValueFrom, of} from 'rxjs';
import {map} from 'rxjs/operators';

import {BaseFormComponent} from '@app/components/base-form.component';
import {DataTable2Definition, DataTableDefinition} from '@app/components/data-tables.util';
import {Configuration} from "@app/core/config/configuration";
import {MessagesInterceptorStateService} from '@app/core/interceptors/messages.interceptor';
import {
  Application,
  ApplicationService,
  CartographyGroupProjection,
  CartographyGroupService,
  CodeListService,
  Role,
  RoleService,
  TaskProjection,
  TaskService,
  TerritoryProjection,
  TerritoryService,
  TranslationService,
  Tree,
  User,
  UserConfiguration,
  UserConfigurationProjection,
  UserConfigurationService,
  UserService,
} from '@app/domain';
import {Status, onCreate, onDelete, onUpdate, onUpdatedRelation} from '@app/frontend-gui/src/lib/public_api';
import {ErrorHandlerService} from '@app/services/error-handler.service';
import {LoadingOverlayService} from "@app/services/loading-overlay.service";
import {LoggerService} from '@app/services/logger.service';
import {UtilsService} from '@app/services/utils.service';

@Component({
    selector: 'app-role-form',
    templateUrl: './role-form.component.html',
    styles: [],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class RoleFormComponent extends BaseFormComponent<Role> {
  readonly config = Configuration.ROLE;

  /**
   * Data table configuration for managing application parameters.
   * Provides CRUD operations for parameters with validation and type management.
   * Columns: checkbox, name (editable), value (editable), type (non-editable), status
   */
  readonly applicationsTable: DataTableDefinition<Application, Application>

  readonly tasksTable: DataTableDefinition<TaskProjection, TaskProjection>

  readonly userConfigurationsTable: DataTable2Definition<UserConfigurationProjection, User, TerritoryProjection>

  readonly permissionsTable: DataTableDefinition<CartographyGroupProjection, CartographyGroupProjection>

  readonly treesTable: DataTableDefinition<Tree, Tree>

  constructor(
    dialog: MatDialog,
    translateService: TranslateService,
    translationService: TranslationService,
    codeListService: CodeListService,
    loggerService: LoggerService,
    errorHandler: ErrorHandlerService,
    activatedRoute: ActivatedRoute,
    router: Router,
    loadingService: LoadingOverlayService,
    messagesInterceptorState: MessagesInterceptorStateService,
    private readonly roleService: RoleService,
    public cartographyGroupService: CartographyGroupService,
    public tasksService: TaskService,
    public applicationService: ApplicationService,
    public userConfiguraitonService: UserConfigurationService,
    public userService: UserService,
    public territoryService: TerritoryService,
    public utils: UtilsService,
  ) {
    super(dialog, translateService, translationService, codeListService, loggerService, errorHandler, activatedRoute, router, loadingService, messagesInterceptorState);
    this.applicationsTable = this.defineApplicationsTable();
    this.tasksTable = this.defineTasksTable();
    this.userConfigurationsTable = this.defineUserConfigurationsTable();
    this.permissionsTable = this.definePermissionsTable();
    this.treesTable = this.defineTreesTable();
  }

  /**
   * Initializes component data before fetching.
   * Sets up data tables, translations, and situation map list.
   */
  override async preFetchData() {
    await this.initCodeLists(['cartographyPermission.type']);
    this.dataTables
      .register(this.applicationsTable)
      .register(this.tasksTable)
      .register(this.userConfigurationsTable)
      .register(this.permissionsTable)
      .register(this.treesTable);
  }

    /**
   * Fetches the original entity by ID.
   * @returns Promise of Role
   */
    override fetchOriginal(): Promise<Role> {
      return firstValueFrom(this.roleService.get(this.entityID));
    }

  /**
   * Creates a copy of an existing entity for duplication.
   * @returns Promise of duplicated Role entity
   */
  override fetchCopy(): Promise<Role> {
    return firstValueFrom(this.roleService.get(this.duplicateID).pipe(map((copy: Role) => {
      copy.name = this.translateService.instant("common.copyPrefix") + copy.name;
      return copy;
    })));
  }

  /**
   * Creates an empty entity with default values.
   * @returns New Role instance.
   */
    override empty(): Role {
      return new Role()
    }

  /**
   * Initializes form data after entity is fetched.
   * Sets up reactive form with entity values and validation rules.
   * @throws Error if entity is undefined
   */
  override postFetchData() {
    if (!this.entityToEdit) {
      throw new Error('Cannot initialize form: entity is undefined');
    }
    this.entityForm = new UntypedFormGroup({
      name: new UntypedFormControl(this.entityToEdit.name, [Validators.required, Validators.maxLength(250)]),
      description: new UntypedFormControl(this.entityToEdit.description, [Validators.maxLength(500)]),
    });
  }

  /**
   * Creates an Role object from the current form values.
   *
   * @param id - Optional ID for the new object, used when updating
   * @returns New Role instance populated with form values
   */
  createObject(id: number = null): Role {
    let safeToEdit = Role.fromObject(this.entityToEdit);
    const formValues = this.entityForm.getRawValue();
    safeToEdit = Object.assign(safeToEdit,
      formValues,
      {
        id: id,
      }
    );
    return Role.fromObject(safeToEdit);
  }

  /**
   * Creates a new entity or duplicates an existing one.
   * @returns Promise of created entity ID
   */
  override async createEntity(): Promise<number> {
    const entityToCreate = this.createObject();
    const response = await firstValueFrom(this.roleService.create(entityToCreate));
    return response.id;
  }

  /**
   * Updates an existing entity with form values.
   */
  override async updateEntity() {
    const entityToUpdate = this.createObject(this.entityID);
    await firstValueFrom(this.roleService.update(entityToUpdate));
  }

  /**
   * Validates if the form can be saved.
   * @returns boolean indicating if save is allowed
   */
  override canSave(): boolean {
    return this.entityForm?.valid ?? false;
  }


  private defineUserConfigurationsTable(): DataTable2Definition<UserConfigurationProjection, User, TerritoryProjection> {
    return DataTable2Definition.builder<UserConfigurationProjection, User, TerritoryProjection>(this.dialog, this.errorHandler, this.loadingService)
      .withRelationsColumns([
        this.utils.getSelCheckboxColumnDef(),
        Object.assign(this.utils.getRouterLinkColumnDef('entity.role.users.user', 'user', '/user/:id/userForm', {id: 'userId'}), {flex: 1, minWidth: 140}),
        Object.assign(this.utils.getRouterLinkColumnDef('entity.role.users.territory', 'territory', '/territory/:id/territoryForm', {id: 'territoryId'}), {flex: 1, minWidth: 140}),
        Object.assign(this.utils.getBooleanColumnDef('entity.role.users.appliesToChildrenTerritories', 'appliesToChildrenTerritories', true), {flex: 0, minWidth: 60, maxWidth: 220}),
        Object.assign(this.utils.getDateColumnDef('entity.role.users.createdDate', 'createdDate', false), {flex: 0, minWidth: 120}),
        this.utils.getStatusColumnDef()
      ])
      .withRelationsOrder('name')
      .withRelationsFetcher(() => {
        if (this.isNew()) {
          return of([]);
        }
        return this.entityToEdit.getRelationArrayEx(UserConfigurationProjection, 'userConfigurations', {projection: 'view'})
      })
      .withFieldRestrictions(['userId', 'territoryId', 'appliesToChildrenTerritories'])
      .withRelationsUpdater(async (userConfigurations: (UserConfigurationProjection & Status)[]) => {
        await onCreate(userConfigurations).forEach(item => {
          const newItem = UserConfiguration.fromObject(item);
          newItem.user = this.userService.createProxy(item.userId);
          newItem.territory = this.territoryService.createProxy(item.territoryId);
          newItem.role = this.roleService.createProxy(this.entityID);
          return this.userConfiguraitonService.create(newItem);
        });
        await onUpdate(userConfigurations).forEach(item => {
          const newItem = UserConfiguration.fromObject(item);
          delete newItem.user;
          delete newItem.territory;
          delete newItem.role;
          return this.userConfiguraitonService.update(newItem);
        }
        );
        await onDelete(userConfigurations).forEach(item => {
          const newItem = this.userConfiguraitonService.createProxy(item.id)
          return this.userConfiguraitonService.delete(newItem);
        });
      })
      .withTargetToRelation((users: User[], territories: TerritoryProjection[]) => {
        const relations: UserConfigurationProjection[] = [];
        territories.forEach(territory => {
          users.forEach(user => {
            relations.push(Object.assign(new UserConfigurationProjection(), {
              user: user.username,
              userId: user.id,
              territory: territory.name,
              territoryId: territory.id,
              role: this.entityToEdit.name,
              roleId: this.entityToEdit.id,
              appliesToChildrenTerritories: false,
              createdDate: new Date().toISOString()
            }));
          });
        });
        return relations;
      })
      .withTargetsTitle('entity.role.users.title')
      .withTargetsLeftColumns([
        this.utils.getSelCheckboxColumnDef(),
        this.utils.getNonEditableColumnDef('entity.role.users.user.title', 'username'),
        this.utils.getNonEditableColumnDef('entity.role.users.user.firstName', 'firstName'),
        this.utils.getNonEditableColumnDef('entity.role.users.user.lastName', 'lastName'),
      ])
      .withTargetsLeftTitle('entity.role.users.user.title')
      .withTargetsLeftFetcher(() => this.userService.fetchAllItems())
      .withTargetsRightColumns([
        this.utils.getSelCheckboxColumnDef(),
        this.utils.getNonEditableColumnDef('common.form.name', 'name'),
        this.utils.getNonEditableColumnDef('common.form.code', 'code'),
        this.utils.getNonEditableColumnDef('common.form.type', 'typeName'),
      ])
      .withTargetsRightTitle('entity.role.users.territory.title')
      .withTargetsRightFetcher(() => this.territoryService.fetchProjectionItems(TerritoryProjection))
      .build();
  }

  private defineTasksTable(): DataTableDefinition<TaskProjection, TaskProjection> {
    return DataTableDefinition.builder<TaskProjection, TaskProjection>(this.dialog, this.errorHandler, this.loadingService)
      .withRelationsColumns([
        this.utils.getSelCheckboxColumnDef(),
        this.utils.getRouterLinkColumnDef('common.form.name', 'name', '/tasks/:id/:typeId', {
          id: 'id',
          typeId: 'typeId'
        }),
        this.utils.getNonEditableColumnDef('entity.taskType.label', 'typeTitle'),
        this.utils.getStatusColumnDef()
      ])
      .withRelationsOrder('name')
      .withRelationsFetcher(() => {
        if (this.isNew()) {
          return of([]);
        }
        return this.entityToEdit.getRelationArrayEx(TaskProjection, 'tasks', {
          projection: 'view',
          lang: this.requestLang(),
        })
      })
      .withRelationsUpdater(async (tasks: (TaskProjection & Status)[]) => {
        const activeTasks = tasks.filter(task => task.status !== 'pendingDelete');
        const newItems = activeTasks.map(item => this.tasksService.createProxy(item.id));
        await firstValueFrom(this.entityToEdit.substituteAllRelation('tasks', newItems));
      })
      .withTargetsColumns([
        this.utils.getSelCheckboxColumnDef(),
        this.utils.getNonEditableColumnDef('common.form.name', 'name'),
        this.utils.getNonEditableColumnDef('entity.taskType.label', 'typeTitle', 100, 500),
      ])
      .withTargetsOrder('name')
      .withTargetsFetcher(() => this.tasksService.fetchProjectionItems(TaskProjection, {
        params: [{key: 'lang', value: this.requestLang()}],
      }))
      .withTargetInclude((tasks: (TaskProjection)[]) => (item: TaskProjection) => {
        return !tasks.some((task) => task.id === item.id);
      })
      .withTargetToRelation((items) => items)
      .withTargetsTitle('entity.role.tasks.title')
      .withTargetsOrder('name')
      .build();
  }


  private defineApplicationsTable(): DataTableDefinition<Application, Application> {
    return DataTableDefinition.builder<Application, Application>(this.dialog, this.errorHandler, this.loadingService)
      .withRelationsColumns([
        this.utils.getSelCheckboxColumnDef(),
        this.utils.getRouterLinkColumnDef('common.form.name', 'name', '/application/:id/applicationForm', {id: 'id'}),
        this.utils.getNonEditableColumnDef('common.form.description', 'description', 100, 500),
        this.utils.getStatusColumnDef()
      ])
      .withRelationsOrder('name')
      .withRelationsFetcher(() => {
        if (this.isNew()) {
          return of([]);
        }
        return this.entityToEdit.getRelationArrayEx<Application>(Application, 'applications')
      })
      .withRelationsUpdater(async (applications: (Application & Status)[]) => {
        await onUpdatedRelation(applications).forAll(items =>
          this.entityToEdit.substituteAllRelation('applications', items)
        );
      })
      .withTargetsColumns([
        this.utils.getSelCheckboxColumnDef(),
        this.utils.getNonEditableColumnDef('common.form.name', 'name'),
        this.utils.getNonEditableColumnDef('common.form.description', 'description', 100, 500),
      ])
      .withTargetsOrder('name')
      .withTargetsFetcher(() => this.applicationService.fetchAllItems())
      .withTargetInclude((applications: (Application)[]) => (item: Application) => {
        return !applications.some((application) => application.id === item.id);
      })
      .withTargetToRelation((items) => items)
      .withTargetsTitle('entity.role.applications.title')
      .withTargetsOrder('name')
      .build();
    }

  /** Read-only: a role's permission groups are assigned from the permission form. */
  private definePermissionsTable(): DataTableDefinition<CartographyGroupProjection, CartographyGroupProjection> {
    return DataTableDefinition.builder<CartographyGroupProjection, CartographyGroupProjection>(this.dialog, this.errorHandler, this.loadingService)
      .withRelationsColumns([
        Object.assign(this.utils.getRouterLinkColumnDef('common.form.name', 'name', '/layersPermits/:id/layersPermitsForm', {id: 'id'}), {flex: 3, minWidth: 160}),
        Object.assign(this.utils.getNonEditableColumnWithCodeListDef('common.form.type', 'type', () => this.codeList('cartographyPermission.type')), {flex: 1, minWidth: 120}),
      ])
      .withRelationsOrder('name')
      .withRelationsFetcher(() => {
        if (this.isNew()) {
          return of([]);
        }
        return this.entityToEdit.getRelationArrayEx(CartographyGroupProjection, 'permissions', {projection: 'view'})
      })
      .build();
  }

  /** Read-only: a role's trees are assigned from the tree form. */
  private defineTreesTable(): DataTableDefinition<Tree, Tree> {
    return DataTableDefinition.builder<Tree, Tree>(this.dialog, this.errorHandler, this.loadingService)
      .withRelationsColumns([
        Object.assign(this.utils.getRouterLinkColumnDef('common.form.name', 'name', '/trees/:id/treesForm', {id: 'id'}), {flex: 1, minWidth: 160}),
        Object.assign(this.utils.getNonEditableColumnDef('common.form.description', 'description'), {flex: 2, minWidth: 160}),
      ])
      .withRelationsOrder('name')
      .withRelationsFetcher(() => {
        if (this.isNew()) {
          return of([]);
        }
        return this.entityToEdit.getRelationArrayEx(Tree, 'trees')
      })
      .build();
  }
}
