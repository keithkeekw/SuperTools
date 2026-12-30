import { useCallback, useEffect, useState } from 'react';
import type {
  BulkImportEmployeesResponse,
  CreateEmployeeRequest,
  EmsDepartment,
  EmsNoteType,
  Employee,
  UpdateEmployeeRequest,
} from '@supertools/shared';
import {
  archiveEmsEmployee,
  bulkImportEmsEmployees,
  createEmsDepartment,
  createEmsEmployee,
  createEmsNoteType,
  createEmsTeam,
  deleteEmsDepartment,
  deleteEmsEmployee,
  deleteEmsNoteType,
  deleteEmsTeam,
  getEmsDepartments,
  getEmsEmployees,
  getEmsNoteTypes,
  renameEmsDepartment,
  renameEmsNoteType,
  renameEmsTeam,
  restoreEmsEmployee,
  updateEmsEmployee,
} from '@/api';
import { errorMessage } from './ems-utils';

export type EmsLoadStatus = 'loading' | 'ready' | 'error';

export function useEms() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<EmsDepartment[]>([]);
  const [noteTypes, setNoteTypes] = useState<EmsNoteType[]>([]);
  const [status, setStatus] = useState<EmsLoadStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);

    Promise.all([getEmsEmployees(), getEmsDepartments(), getEmsNoteTypes()]).then(
      ([employeeList, departmentList, noteTypeList]) => {
        if (cancelled) {
          return;
        }
        setEmployees(employeeList);
        setDepartments(departmentList);
        setNoteTypes(noteTypeList);
        setStatus('ready');
      },
      (requestError: unknown) => {
        if (cancelled) {
          return;
        }
        setStatus('error');
        setError(errorMessage(requestError));
      },
    );

    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const reload = useCallback(() => {
    setReloadToken((value) => value + 1);
  }, []);

  const refreshOrgData = useCallback(async () => {
    const [employeeList, departmentList] = await Promise.all([
      getEmsEmployees(),
      getEmsDepartments(),
    ]);
    setEmployees(employeeList);
    setDepartments(departmentList);
  }, []);

  const createEmployee = useCallback(async (input: CreateEmployeeRequest) => {
    const created = await createEmsEmployee(input);
    setEmployees((current) => [...current, created]);
    return created;
  }, []);

  const editEmployee = useCallback(
    async (id: string, input: UpdateEmployeeRequest) => {
      const updated = await updateEmsEmployee(id, input);
      setEmployees((current) =>
        current.map((employee) =>
          employee.id === updated.id ? updated : employee,
        ),
      );
      return updated;
    },
    [],
  );

  const archiveEmployee = useCallback(async (id: string) => {
    const updated = await archiveEmsEmployee(id);
    setEmployees((current) =>
      current.map((employee) =>
        employee.id === updated.id ? updated : employee,
      ),
    );
    return updated;
  }, []);

  const restoreEmployee = useCallback(async (id: string) => {
    const updated = await restoreEmsEmployee(id);
    setEmployees((current) =>
      current.map((employee) =>
        employee.id === updated.id ? updated : employee,
      ),
    );
    return updated;
  }, []);

  const removeEmployee = useCallback(async (id: string) => {
    await deleteEmsEmployee(id);
    setEmployees((current) => current.filter((employee) => employee.id !== id));
  }, []);

  const bulkImport = useCallback(
    async (csv: string): Promise<BulkImportEmployeesResponse> => {
      const result = await bulkImportEmsEmployees(csv);
      const employeeList = await getEmsEmployees();
      setEmployees(employeeList);
      return result;
    },
    [],
  );

  const addDepartment = useCallback(
    async (name: string) => {
      await createEmsDepartment(name);
      await refreshOrgData();
    },
    [refreshOrgData],
  );

  const renameDepartment = useCallback(
    async (id: string, name: string) => {
      await renameEmsDepartment(id, name);
      await refreshOrgData();
    },
    [refreshOrgData],
  );

  const removeDepartment = useCallback(
    async (id: string) => {
      await deleteEmsDepartment(id);
      await refreshOrgData();
    },
    [refreshOrgData],
  );

  const addTeam = useCallback(
    async (departmentId: string, name: string) => {
      await createEmsTeam(departmentId, name);
      await refreshOrgData();
    },
    [refreshOrgData],
  );

  const renameTeam = useCallback(
    async (id: string, name: string) => {
      await renameEmsTeam(id, name);
      await refreshOrgData();
    },
    [refreshOrgData],
  );

  const removeTeam = useCallback(
    async (id: string) => {
      await deleteEmsTeam(id);
      await refreshOrgData();
    },
    [refreshOrgData],
  );

  const refreshNoteTypes = useCallback(async () => {
    setNoteTypes(await getEmsNoteTypes());
  }, []);

  const addNoteType = useCallback(
    async (name: string) => {
      await createEmsNoteType(name);
      await refreshNoteTypes();
    },
    [refreshNoteTypes],
  );

  const renameNoteType = useCallback(
    async (id: string, name: string) => {
      await renameEmsNoteType(id, name);
      await refreshNoteTypes();
    },
    [refreshNoteTypes],
  );

  const removeNoteType = useCallback(
    async (id: string) => {
      await deleteEmsNoteType(id);
      await refreshNoteTypes();
    },
    [refreshNoteTypes],
  );

  return {
    employees,
    departments,
    noteTypes,
    status,
    error,
    reload,
    createEmployee,
    editEmployee,
    archiveEmployee,
    restoreEmployee,
    removeEmployee,
    bulkImport,
    addDepartment,
    renameDepartment,
    removeDepartment,
    addTeam,
    renameTeam,
    removeTeam,
    addNoteType,
    renameNoteType,
    removeNoteType,
  };
}
